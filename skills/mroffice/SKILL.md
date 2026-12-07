---
name: mroffice
description: Work with the current VOS user's documents in V-Office Editors through MR Office MCP. Use when asked to list, create, read, or revise those documents.
---

# MR Office MCP on VOS

Use the tenant-scoped capability socket. The gateway attaches the current user's VOS identity. No token is needed in the command or in the prompt.

```bash
node /opt/v-harness/skills/mroffice/scripts/mroffice.mjs list
node /opt/v-harness/skills/mroffice/scripts/mroffice.mjs call list_documents '{}'
node /opt/v-harness/skills/mroffice/scripts/mroffice.mjs call create_document '{"title":"Meeting notes","kind":"document","content":"# Meeting notes"}'
```

Use the schemas from `list` for other tools. Use the document ID returned by one call in subsequent calls. Before changing a saved document, read its current revision and use the revision parameter where the tool accepts one. After creating or editing a document, give the user its name and tell them to open **V-Office Editors → My documents** on their device.

If the gateway reports missing VOS login, ask the user to reopen v-harness in VOS. If the gateway reports that the service is unavailable, check that V-Office Editors is installed and enabled on the same device.
