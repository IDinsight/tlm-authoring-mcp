# Projection fails on OpenAI models: `WindowAnswer.value` has no `type`

**Version:** pydelity 0.7.1, Python 3.13, macOS
**Model:** `openai:gpt-6.2-astra` (native structured output)

## What happens

With a user schema (`--schema`), every step up to projection completes. Projection then fails
on its first window, before the model reads anything:

```
ProviderError: openai:gpt-6.2-astra: Invalid schema for response_format 'WindowAnswer':
In context=(), schema must have a 'type' key.
The request was for projection, projector, before_first_heading.
```

The run ends `failed` with no `domain.json`, after spending $16.54 on the earlier steps
(survey 0.30, extraction 7.75, page breaks 3.96, assembly 1.98, schema 2.56).

## Why

`pydelity/projecting/schemas.py:342` declares the projector's answer as

```python
class WindowAnswer(_Output):
    value: JsonValue
```

and `pydantic` renders `JsonValue` as an empty schema:

```json
{"$defs": {"JsonValue": {}},
 "properties": {"value": {"$ref": "#/$defs/JsonValue"}},
 "required": ["value"], "type": "object"}
```

`structured_output()` (`providers/factory.py:201`) wraps it in `NativeOutput`, which OpenAI
sends in strict mode. Strict mode requires every schema node to name a `type`, so the empty
`JsonValue` is refused. Our own schema is not involved: it passes `check_keywords`,
`check_keys` and `check_verbatim` with no failures.

## To reproduce

Any PDF, any schema accepted by the schema step, then:

```bash
pydelity guide.pdf --schema schema.json --model openai:gpt-6.2-astra --no-pause
```

## Possible fixes

1. Build `WindowAnswer` per run with `value` typed by the answer form pydelity already derives
   from the user schema (nullable), so the request is a full, typed schema. This also lets the
   model's own decoder enforce the shape.
2. Or, for OpenAI, ask for projection with `PromptedOutput` (or `NativeOutput(strict=False)`)
   and keep the existing `check_answer` validation.
3. Either way, a dry check at startup that each step's output schema is accepted by the chosen
   provider would fail the run before any money is spent, rather than at the last step.

Workaround on our side: we compared against `document.json`, which holds everything the
earlier steps produced.
