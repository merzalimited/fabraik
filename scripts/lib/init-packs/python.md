# Python pack

## Rules

1. First-party code is type-checked by mypy in strict mode.

## Tool config

`pyproject.toml`: the Ruff rule families, pytest's import mode and mypy's strict mode. In
importlib mode, test modules cannot import one another.

```toml
[tool.ruff.lint]
extend-select = ["TRY", "DTZ", "PT", "ERA", "ARG", "S", "RUF100", "BLE", "ASYNC"]
ignore = ["TRY003"]

[tool.pytest.ini_options]
addopts = "--import-mode=importlib"

[tool.mypy]
strict = true
```
