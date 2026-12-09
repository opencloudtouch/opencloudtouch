"""Entry point for running opencloudtouch as module."""

import uvicorn

from opencloudtouch.core.config import get_config
from opencloudtouch.main import app

if __name__ == "__main__":
    cfg = get_config()
    # h11 keeps header name casing; the speaker needs "Refresh"/"Credentials" exact.
    uvicorn.run(app, host=cfg.host, port=cfg.port, http="h11")  # nosec B104
