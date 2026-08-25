import re


class GoGenerator:
    SERVICE_TEMPLATE = """\
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
)

// ---------------------------------------------------------
// VALIDATED DOMAIN LOGIC
// (Certified by Rosetta Equivalence Pipeline)
// ---------------------------------------------------------
{func_source}

// ---------------------------------------------------------
// HTTP HANDLER
// ---------------------------------------------------------
func handle{method_pascal}(w http.ResponseWriter, r *http.Request) {{
	if r.Method != http.MethodPost {{
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}}
	var payload map[string]interface{{}}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {{
		http.Error(w, fmt.Sprintf("Bad request: %v", err), http.StatusBadRequest)
		return
	}}
	result := {func_name}(payload)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(result)
}}

func main() {{
	http.HandleFunc("{route_path}", handle{method_pascal})
	fmt.Println("Listening on :8080")
	http.ListenAndServe(":8080", nil)
}}
"""

    def generate_service_code(self, func_source: str, method_name: str) -> str:
        safe = method_name.replace("<", "").replace(">", "").replace("-", "_")
        func_name = f"calculate{safe[0].upper()}{safe[1:]}"
        method_pascal = safe[0].upper() + safe[1:]
        route_path = self.route_prefix_for(method_name)
        return self.SERVICE_TEMPLATE.format(
            func_source=func_source,
            method_pascal=method_pascal,
            func_name=func_name,
            route_path=route_path,
        )

    def route_prefix_for(self, method_name: str) -> str:
        route_path = method_name
        for prefix in ("get", "calculate"):
            if route_path.startswith(prefix):
                route_path = route_path[len(prefix):]
                break
        route_path = re.sub(r'(?<!^)([A-Z][a-z]|(?<=[a-z])[A-Z])', r'-\1', route_path).lower()
        return f"/{route_path}"

    def file_extension(self) -> str:
        return ".go"

    def entry_command(self) -> str:
        return "go run"
