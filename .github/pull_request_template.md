## What changes

## Checklist

- [ ] A UI change is on both the Windows and Android apps.
- [ ] Every decision is in the affected docs.
- [ ] If an app now needs something a released server doesn't have, `PROTOCOL_VERSION` is raised by one.
- [ ] If the server drops something older apps need, both apps already have a stable release that works without it, and `OLDEST_ACCEPTED_PROTOCOL` is raised.

The [protocol version rules](https://github.com/DKLokeswaran/botsman/blob/main/docs/decisions/stack.md#protocol-version) explain the last two.
