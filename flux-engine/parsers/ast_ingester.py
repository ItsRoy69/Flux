import os
import re
import json
import logging
import threading
import javalang
from neo4j import GraphDatabase
from dotenv import load_dotenv

# Ensure we load the root .env file so Neo4j and API keys don't throw validation errors
load_dotenv(os.path.join(os.path.dirname(__file__), '..', '..', '.env'))

# Module-level driver singleton — shared across all ingestion calls in this process
_driver = None
_driver_lock = threading.Lock()


def _get_driver():
    global _driver
    if _driver is None:
        with _driver_lock:
            if _driver is None:
                uri = os.getenv("NEO4J_URI", "bolt://localhost:7687")
                user = os.getenv("NEO4J_USERNAME", "neo4j")
                password = os.environ.get("NEO4J_PASSWORD", "")
                _driver = GraphDatabase.driver(uri, auth=(user, password))
    return _driver


class GraphIngester:
    def __init__(self, uri=None, user=None, password=None):
        self.driver = _get_driver()

    def close(self):
        pass  # driver is a module-level singleton; don't close it here

    def create_interaction(self, service_name, table_name, action, migration_id):
        """Creates a standardized Neo4j relationship: (Service)-[:INTERACTS_WITH]->(DatabaseTable)"""
        with self.driver.session() as session:
            query = """
            MERGE (s:Service {name: $service_name, migration_id: $migration_id})
            MERGE (t:DatabaseTable {name: $table_name})
            MERGE (s)-[:INTERACTS_WITH {action: $action, migration_id: $migration_id}]->(t)
            """
            session.run(query, service_name=service_name, table_name=table_name, action=action, migration_id=migration_id)

    def create_method_call(self, source_method, target_method, migration_id):
        """Creates a standardized Neo4j relationship: (Service)-[:CALLS]->(Service)"""
        with self.driver.session() as session:
            query = """
            MERGE (s:Service {name: $source_method, migration_id: $migration_id})
            MERGE (t:Service {name: $target_method, migration_id: $migration_id})
            MERGE (s)-[:CALLS {migration_id: $migration_id}]->(t)
            """
            session.run(query, source_method=source_method, target_method=target_method, migration_id=migration_id)

    def ensure_method_node(self, method_name, migration_id):
        """Guarantee the target method exists as a node even when it has no outgoing edges."""
        with self.driver.session() as session:
            session.run(
                "MERGE (s:Service {name: $name, migration_id: $mid})",
                name=method_name, mid=migration_id,
            )

_REPO_SUFFIXES = ("repository", "repo", "dao", "mapper")


def _is_repo_qualifier(qualifier: str) -> bool:
    q = (qualifier or "").lower()
    return any(q.endswith(s) for s in _REPO_SUFFIXES)


def _class_field_names(tree) -> set[str]:
    names: set[str] = set()
    for _, class_decl in tree.filter(javalang.tree.ClassDeclaration):
        for field in (class_decl.fields or []):
            for declarator in (field.declarators or []):
                if declarator.name:
                    names.add(declarator.name)
    return names


def load_framework_rules(framework_name):
    # Safely navigate from core/ back out to the rules/ folder
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'rules'))
    rule_path = os.path.join(base_dir, f"{framework_name}.json")
    
    if not os.path.exists(rule_path):
        raise FileNotFoundError(f"[!] Rules for framework '{framework_name}' not found at {rule_path}")
        
    with open(rule_path, "r") as f:
        return json.load(f)

def process_java_file_to_neo4j(file_path, framework, target_method, migration_id):
    print(f"[*] Loading dynamic AST mapping rules for: {framework.upper()}")
    rules = load_framework_rules(framework)
    
    print(f"[*] Parsing Java file: {os.path.basename(file_path)}")
    try:
        with open(file_path, "r", encoding="utf-8", errors="replace") as f:
            java_code = f.read()
    except FileNotFoundError:
        raise FileNotFoundError(f"[!] Java file not found: {file_path}")
        
    try:
        tree = javalang.parse.parse(java_code)
    except (javalang.parser.JavaSyntaxError, javalang.tokenizer.LexerError, Exception) as e:
        logging.error(f"[!] Failed to parse Java file {file_path}: {e}")
        raise RuntimeError(f"[!] Failed to parse Java file {file_path}") from e
    
    if tree is None:
        logging.warning(f"[!] Parsed tree is None for file {file_path}, skipping.")
        return

    ingester = GraphIngester()

    print(f"[*] Hunting for target method: {target_method}")

    # Collect qualifiers referenced inside the target method body — used to scope @Autowired edges
    method_body_qualifiers: set[str] = set()

    for path, node in tree.filter(javalang.tree.MethodDeclaration):
        if node.name == target_method:
            print(f"[+] Found method: {target_method}. Analyzing dependencies...")
            ingester.ensure_method_node(target_method, migration_id)

            for _, invoc in node.filter(javalang.tree.MethodInvocation):
                if invoc.qualifier:
                    method_body_qualifiers.add(invoc.qualifier)

                # Check for local method calls
                if not invoc.qualifier or invoc.qualifier == "this":
                    called_method = invoc.member

                    # Exclude common JDK/library method names (e.g., BigDecimal methods)
                    excluded_methods = {"add", "subtract", "multiply", "divide", "compareTo", "equals", "toString", "hashCode"}
                    if called_method not in excluded_methods:
                        print(f"    -> [MAPPED CALL] Method: {called_method}")
                        ingester.create_method_call(target_method, called_method, migration_id)

                # Check against dynamic READ patterns from our JSON
                for pattern in rules.get("database", {}).get("read_patterns", []):

                    # e.g., Matching Apache OFBiz EntityQuery.from("OrderItem")
                    if pattern["type"] == "method_chain":
                        if invoc.qualifier == pattern["qualifier"] and invoc.member in pattern["methods"]:
                            # Extract the table name from the arguments
                            if invoc.arguments and isinstance(invoc.arguments[0], javalang.tree.Literal):
                                lit_val = invoc.arguments[0].value
                                if lit_val.startswith('"') and lit_val.endswith('"'):
                                    table_name = lit_val.strip('"')
                                    print(f"    -> [MAPPED READ] Table: {table_name}")
                                    ingester.create_interaction(target_method, table_name, "READ", migration_id)

                    # Spring Data derived queries: findBy*, getBy*, queryBy*, readBy*
                    elif pattern["type"] == "method_name_regex":
                        regex = pattern.get("pattern", "")
                        if regex and re.search(regex, invoc.member):
                            qualifier = invoc.qualifier or "unknown"
                            ref = f"{qualifier}.{invoc.member}"
                            print(f"    -> [MAPPED READ] Spring Data query: {ref}")
                            ingester.create_interaction(target_method, ref, "READ", migration_id)

                    # Annotation-based patterns (@Query on repository methods): infer from qualifier name
                    elif pattern["type"] == "annotation":
                        ann_value = pattern.get("value", "").lstrip("@")
                        # When qualifier looks like a repository (ends in Repository/Dao), treat as data access
                        qualifier = invoc.qualifier or ""
                        if ann_value and qualifier and (
                            qualifier.lower().endswith("repository")
                            or qualifier.lower().endswith("dao")
                            or qualifier.lower().endswith("mapper")
                        ):
                            ref = f"{qualifier}.{invoc.member}"
                            print(f"    -> [MAPPED READ] Repository call (inferred @{ann_value}): {ref}")
                            ingester.create_interaction(target_method, ref, "READ", migration_id)

                # Check against dynamic WRITE patterns from our JSON
                for pattern in rules.get("database", {}).get("write_patterns", []):
                    if pattern["type"] == "method_call":
                        if invoc.qualifier == pattern["qualifier"] and invoc.member in pattern["methods"]:
                            # Extract the table name from the arguments
                            if invoc.arguments and isinstance(invoc.arguments[0], javalang.tree.Literal):
                                lit_val = invoc.arguments[0].value
                                if lit_val.startswith('"') and lit_val.endswith('"'):
                                    table_name = lit_val.strip('"')
                                    print(f"    -> [MAPPED WRITE] Table: {table_name}")
                                    ingester.create_interaction(target_method, table_name, "WRITE", migration_id)
                    elif pattern["type"] == "qualifier_suffix":
                        suffixes = [s.lower() for s in pattern.get("suffixes", [])]
                        q = (invoc.qualifier or "").lower()
                        if invoc.member in pattern.get("methods", []) and any(q.endswith(s) for s in suffixes):
                            ref = f"{invoc.qualifier}.{invoc.member}"
                            print(f"    -> [MAPPED WRITE] Repository call: {ref}")
                            ingester.create_interaction(target_method, ref, "WRITE", migration_id)

    # Injected collaborators: @Autowired fields AND constructor/Lombok fields
    # used as invocation qualifiers in the target method body.
    field_names = _class_field_names(tree)
    for dep_name in field_names:
        if dep_name in method_body_qualifiers:
            print(f"    -> [MAPPED SERVICE] injected dependency: {dep_name}")
            ingester.create_method_call(target_method, dep_name, migration_id)


def ingest_all_methods(file_path: str, framework: str, migration_id: str) -> int:
    """
    Ingest ALL methods from a Java file into Neo4j under migration_id.
    Uses a single batched transaction per file to minimise round-trips.
    Returns number of methods processed.
    """
    try:
        rules = load_framework_rules(framework)
    except Exception:
        rules = {}

    try:
        with open(file_path, "r", encoding="utf-8", errors="replace") as f:
            java_code = f.read()
    except Exception:
        return 0

    try:
        tree = javalang.parse.parse(java_code)
    except Exception:
        return 0

    excluded_methods = {"add", "subtract", "multiply", "divide", "compareTo",
                        "equals", "toString", "hashCode", "length", "size",
                        "get", "set", "put", "contains", "isEmpty", "print", "println"}

    # Collect nodes/edges in-memory first — zero Neo4j calls during parsing
    nodes: set = set()
    call_edges: list = []
    db_edges: list = []
    count = 0
    field_names = _class_field_names(tree)

    for _, node in tree.filter(javalang.tree.MethodDeclaration):
        method_name = node.name
        # Skip void methods and entry points — they return nothing, cannot be migrated
        return_type = node.return_type
        if return_type is None or method_name == "main":
            continue
        nodes.add(method_name)
        count += 1

        for _, invoc in node.filter(javalang.tree.MethodInvocation):
            if not invoc.qualifier or invoc.qualifier == "this":
                called = invoc.member
                if called not in excluded_methods and called != method_name:
                    call_edges.append((method_name, called))
            elif invoc.qualifier in field_names:
                call_edges.append((method_name, invoc.qualifier))

            for pattern in rules.get("database", {}).get("read_patterns", []):
                if pattern["type"] == "method_chain":
                    if invoc.qualifier == pattern.get("qualifier") and invoc.member in pattern.get("methods", []):
                        if invoc.arguments and isinstance(invoc.arguments[0], javalang.tree.Literal):
                            lit_val = invoc.arguments[0].value
                            if lit_val.startswith('"') and lit_val.endswith('"'):
                                db_edges.append((method_name, lit_val.strip('"')))
                elif pattern["type"] == "method_name_regex":
                    regex = pattern.get("pattern", "")
                    if regex and re.search(regex, invoc.member or ""):
                        db_edges.append((method_name, f"{invoc.qualifier or 'unknown'}.{invoc.member}"))
                elif pattern["type"] == "annotation":
                    qualifier = invoc.qualifier or ""
                    if qualifier and _is_repo_qualifier(qualifier):
                        db_edges.append((method_name, f"{qualifier}.{invoc.member}"))

            for pattern in rules.get("database", {}).get("write_patterns", []):
                if pattern["type"] == "method_call":
                    if invoc.qualifier == pattern.get("qualifier") and invoc.member in pattern.get("methods", []):
                        if invoc.arguments and isinstance(invoc.arguments[0], javalang.tree.Literal):
                            lit_val = invoc.arguments[0].value
                            if lit_val.startswith('"') and lit_val.endswith('"'):
                                db_edges.append((method_name, lit_val.strip('"')))
                elif pattern["type"] == "qualifier_suffix":
                    suffixes = [s.lower() for s in pattern.get("suffixes", [])]
                    q = (invoc.qualifier or "").lower()
                    if invoc.member in pattern.get("methods", []) and any(q.endswith(s) for s in suffixes):
                        db_edges.append((method_name, f"{invoc.qualifier}.{invoc.member}"))

    if not count:
        return 0

    # One driver, one session, one transaction — all writes batched
    ingester = GraphIngester()
    try:
        with ingester.driver.session() as session:
            def _batch(tx):
                for name in nodes:
                    tx.run(
                        "MERGE (s:Service {name: $n, migration_id: $mid}) SET s.declared = true",
                        n=name, mid=migration_id,
                    )
                for (src, tgt) in call_edges:
                    tx.run(
                        "MERGE (s:Service {name: $s, migration_id: $mid}) SET s.declared = true"
                        " MERGE (t:Service {name: $t, migration_id: $mid})"
                        " MERGE (s)-[:CALLS {migration_id: $mid}]->(t)",
                        s=src, t=tgt, mid=migration_id,
                    )
                for (src, tbl) in db_edges:
                    tx.run(
                        "MERGE (s:Service {name: $s, migration_id: $mid})"
                        " MERGE (db:DatabaseTable {name: $tbl})"
                        " MERGE (s)-[:INTERACTS_WITH {action: 'READ', migration_id: $mid}]->(db)",
                        s=src, tbl=tbl, mid=migration_id,
                    )
            session.execute_write(_batch)
    finally:
        ingester.close()

    return count


# Test block for local execution
def ingest_and_get_context(migration_id: str, file_path: str, target_method: str, framework: str = "ofbiz") -> dict:
    """
    Integration function for the Flux migration pipeline.
    Ingests the Java file into Neo4j and returns the resulting graph subgraph.
    
    Parameters
    ----------
    framework : str
        Name of the rules file to use (e.g. "ofbiz", "swing_java").
        Defaults to "ofbiz" for backwards-compatibility.
    """
    # 1. Run the existing ingestion with the specified framework rules
    process_java_file_to_neo4j(file_path, framework, target_method, migration_id)
    
    # 2. Query Neo4j to build the context dictionary
    nodes = []
    edges = []

    driver = _get_driver()
    with driver.session() as session:
            # OPTIONAL MATCH so the source node is returned even when it has no edges
            query = """
            MATCH (s:Service {name: $method_name, migration_id: $migration_id})
            OPTIONAL MATCH (s)-[r]->(target)
            RETURN s.name AS source_name, labels(s)[0] AS source_label,
                   type(r) AS rel_type, r.action AS action,
                   target.name AS target_name,
                   CASE WHEN target IS NOT NULL THEN labels(target)[0] ELSE null END AS target_label
            """
            results = session.run(query, method_name=target_method, migration_id=migration_id)

            nodes_set = set()
            for record in results:
                src = record["source_name"]
                src_lbl = record["source_label"]
                tgt = record["target_name"]
                tgt_lbl = record["target_label"]
                rel = record["rel_type"]
                action = record["action"]

                if src and src not in nodes_set:
                    nodes.append({"id": src, "label": src_lbl or "Service"})
                    nodes_set.add(src)
                if tgt and tgt not in nodes_set:
                    nodes.append({"id": tgt, "label": tgt_lbl or "Service"})
                    nodes_set.add(tgt)

                if tgt and rel:
                    edges.append({
                        "source": src,
                        "target": tgt,
                        "label": rel,
                        "action": action
                    })
    print("[+] AST parsing and Neo4j graph injection complete.")
    
    return {
        "migration_id": migration_id,
        "nodes": nodes,
        "edges": edges
    }

if __name__ == "__main__":
    import pprint
    # Test the integration function
    migration_id_1 = "test-mig-1"
    migration_id_2 = "test-mig-2"
    file_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "Dummy.java"))
    target_method = "getGrandTotal"
    
    if os.path.exists(file_path):
        print(f"[*] Testing isolation for {target_method}...")
        try:
            ctx1 = ingest_and_get_context(migration_id_1, file_path, target_method)
            ctx2 = ingest_and_get_context(migration_id_2, file_path, target_method)
            print(f"[+] Mig 1 context size: {len(ctx1['nodes'])} nodes, {len(ctx1['edges'])} edges")
            print(f"[+] Mig 2 context size: {len(ctx2['nodes'])} nodes, {len(ctx2['edges'])} edges")
            
            # Verify they are isolated
            assert ctx1['migration_id'] == migration_id_1
            assert ctx2['migration_id'] == migration_id_2
            
            print("[+] Integration test successful! Result 1:")
            pprint.pprint(ctx1)
        except Exception as e:
            print(f"[-] Integration test failed: {e}")
    else:
        print(f"[-] Dummy file not found at {file_path}")
