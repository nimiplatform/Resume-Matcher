"""Resume Matcher Backend - Lean & Local"""

# Redact API keys from every log record (server, CLI, MCP and scripts alike):
# provider errors can echo the key, and routes log exception text.
from app.redaction import install_log_redaction  # noqa: E402

install_log_redaction()

__version__ = "1.4.0"
