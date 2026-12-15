"""OpenAPI customisation: publish models FastAPI cannot see from the routes.

Error responses are produced by exception handlers (``JSONResponse``), and SSE
payloads are streamed text, so FastAPI does not see ``ErrorDetail``/``ErrorItem``
or the event models. They are injected into ``components.schemas`` so generated
clients get these contracts; route schemas stay unchanged.
"""

from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel

from opencloudtouch.core.exceptions import ErrorDetail, ErrorItem

_REF_TEMPLATE = "#/components/schemas/{model}"


def install_error_schemas(
    app: FastAPI, extra_models: tuple[type[BaseModel], ...] = ()
) -> None:
    """Make ``app.openapi()`` include ``ErrorDetail``, ``ErrorItem`` and *extra_models*."""
    original = app.openapi

    def openapi() -> dict[str, Any]:
        if app.openapi_schema:
            return app.openapi_schema
        schema = original()
        schemas = schema.setdefault("components", {}).setdefault("schemas", {})
        models: tuple[type[BaseModel], ...] = (ErrorDetail, ErrorItem, *extra_models)
        for model in models:
            model_schema = model.model_json_schema(
                ref_template=_REF_TEMPLATE, mode="serialization"
            )
            for name, definition in model_schema.pop("$defs", {}).items():
                schemas.setdefault(name, definition)
            schemas[model.__name__] = model_schema
        return schema

    app.openapi = openapi  # type: ignore[method-assign]
