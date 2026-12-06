# APIs

SCUM Server Automation serves two HTTP APIs from the manager itself. Both answer JSON, take a key in the
`X-API-Key` header and are created by the owner in the panel under **Settings, API keys**.

| API | For | Base path | Folder |
|---|---|---|---|
| Management API | Reading and changing what the admin panel does, under its permissions | `/api/manage/v1` | [manage/](manage/) |
| Field Console API | Reading what the public Field Console shows, for a website, a bot or an app | `/api/v1` | [field-console/](field-console/) |

Each folder holds the reference, the OpenAPI document, TypeScript types and three runnable examples (curl, Node and
Python, no dependencies). The guides: https://scumsa.com/docs/dev/manage-api and https://scumsa.com/docs/dev/field-console-api.

The files under `api/` are MIT licensed, under the same licence text as the developer examples
([plugins/examples/LICENSE](../plugins/examples/LICENSE)).
