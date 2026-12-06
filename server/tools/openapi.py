"""Write the API's OpenAPI schema to a file (or stdout): uv run python -m tools.openapi <path>.

No server or database is needed: the schema comes from the routes and Pydantic models.
`just api-types` runs it and turns the result into the app's TypeScript types.
"""

import json
import sys

from app.main import app


def main() -> None:
    text = json.dumps(app.openapi(), ensure_ascii=False, indent=2) + "\n"
    if len(sys.argv) > 1:
        with open(sys.argv[1], "w", encoding="utf-8") as f:
            f.write(text)
    else:
        sys.stdout.write(text)


if __name__ == "__main__":
    main()
