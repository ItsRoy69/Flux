import re

class FastAPIGenerator:
    # The standard deterministic template for wrapping a pure calculation function
    # into a production FastAPI router with a Pydantic model.
    SERVICE_TEMPLATE = """\
from typing import Any, Dict
from fastapi import APIRouter
from pydantic import BaseModel

# ---------------------------------------------------------
# VALIDATED DOMAIN LOGIC
# (Certified by Rosetta Equivalence Pipeline)
# ---------------------------------------------------------
{func_source}

# ---------------------------------------------------------
# FASTAPI ROUTER WRAPPER
# ---------------------------------------------------------
router = APIRouter(tags=["Generated Service"])

@{route_decorator}
async def handle_{method_lower}(payload: Dict[str, Any]):
    \"\"\"
    Auto-generated FastAPI endpoint for {method}.
    Wraps the certified pure function logic.
    \"\"\"
    return {func_name}(payload)
"""

    def generate_service_code(self, func_source: str, method_name: str) -> str:
        """
        Generates the target framework service code wrapping the pure function.
        """
        safe_method_name = method_name.replace("<", "").replace(">", "").replace("-", "_")
        method_lower = method_name.lower()
        route_path = self.route_prefix_for(method_name)
        func_name = f"calculate_{safe_method_name}"
        model_name = method_name[0].upper() + method_name[1:]
        
        service_source = self.SERVICE_TEMPLATE.format(
            func_source=func_source,
            method=method_name,
            method_lower=method_lower,
            route_decorator=f"router.post('{route_path}')",
            func_name=func_name,
            model_name=model_name,
        )
        
        return service_source

    def route_prefix_for(self, method_name: str) -> str:
        """
        Generates the standard URL route prefix for the given method name.
        """
        route_path = method_name
        if route_path.startswith("get"):
            route_path = route_path[3:]
        elif route_path.startswith("calculate"):
            route_path = route_path[9:]
        
        # Convert PascalCase/camelCase to kebab-case correctly, keeping acronyms together
        route_path = re.sub(r'(?<!^)([A-Z][a-z]|(?<=[a-z])[A-Z])', r'-\1', route_path).lower()
        route_path = f"/{route_path}"
        return route_path

    def file_extension(self) -> str:
        return ".py"
        
    def entry_command(self) -> str:
        return "python"
