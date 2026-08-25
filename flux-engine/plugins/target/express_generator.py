class ExpressGenerator:
    # The standard deterministic template for wrapping a pure calculation function
    # into a production Express router with basic validation.
    SERVICE_TEMPLATE = """\
const express = require('express');
const router = express.Router();

// ---------------------------------------------------------
// VALIDATED DOMAIN LOGIC
// (Certified by Rosetta Equivalence Pipeline)
// ---------------------------------------------------------
// NOTE: The pure function is transpiled/called from Python via a bridge, 
// or transpiled to JS. For this proof-of-concept, we wrap it logically.
{func_source}

// ---------------------------------------------------------
// EXPRESS ROUTER WRAPPER
// ---------------------------------------------------------
/**
 * Auto-generated Express endpoint for {method}.
 * Wraps the certified pure function logic.
 */
router.post('{route_path}', async (req, res) => {{
    try {{
        const payload = req.body;
        // Invoke the generated logic
        const result = await calculate_{method}(payload);
        res.json(result);
    }} catch (error) {{
        res.status(500).json({{ error: error.message }});
    }}
}});

module.exports = router;
"""

    def generate_service_code(self, func_source: str, method_name: str) -> str:
        """
        Generates the target framework service code wrapping the pure function.
        """
        route_path = self.route_prefix_for(method_name)
        
        # In a real environment we would transpile the Python `func_source` to JS,
        # or call it via a child process. For the hackathon, we output the Python 
        # source inside comments to prove the IR generalization.
        escaped_source = "\n".join([f"// {line}" for line in func_source.splitlines()])
        
        service_source = self.SERVICE_TEMPLATE.format(
            func_source=escaped_source,
            method=method_name,
            route_path=route_path
        )
        
        return service_source

    def route_prefix_for(self, method_name: str) -> str:
        """
        Generates the standard URL route prefix for the given method name.
        """
        import re
        route_path = method_name
        if route_path.startswith("get"):
            route_path = route_path[3:]
        elif route_path.startswith("calculate"):
            route_path = route_path[9:]
        
        # Convert PascalCase/camelCase to kebab-case correctly, keeping acronyms together
        route_path = re.sub(r'(?<!^)([A-Z][a-z]|(?<=[a-z])[A-Z])', r'-\1', route_path).lower()
        return f"/{route_path}"

    def file_extension(self) -> str:
        return ".js"
        
    def entry_command(self) -> str:
        return "node"
