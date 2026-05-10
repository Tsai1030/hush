"""Print the FastAPI app's OpenAPI schema as JSON.

Used by the frontend codegen pipeline so we can generate TypeScript types
without needing the dev server to be running. Pipe stdout to a file:

    uv run python scripts/dump_openapi.py > ../frontend/openapi.json
"""
import json
import os
import sys
from pathlib import Path

# Ensure the production-secrets guard in src/config.py doesn't trip while we
# only want the schema, not a live server.
os.environ.setdefault("DEBUG", "true")

# Add backend project root so `api.*` and `src.*` import correctly when this
# script is invoked from any cwd.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from api.main import app


def main() -> None:
    sys.stdout.write(json.dumps(app.openapi(), indent=2))
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
