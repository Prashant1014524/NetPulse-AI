import re


CISCO_EVENT = re.compile(r"%(?P<facility>[A-Z][A-Z0-9_]*)-(?P<severity>[0-7])-(?P<event>[A-Z0-9_]+):\s*(?P<message>.+)", re.I)
INTERFACE = re.compile(r"\b(?:interface|port)\s+([a-z][a-z0-9./-]*\d[a-z0-9./-]*)", re.I)
TIMESTAMP = re.compile(r"^\s*\*?(?:\d+:\s*)?(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?|[A-Za-z]{3}\s+\d{1,2}\s+\d\d:\d\d:\d\d(?:\.\d+)?)")


def parse_events(log: str):
    events = []
    for line in log.splitlines():
        match = CISCO_EVENT.search(line)
        if not match:
            continue
        message = match.group("message")
        timestamp = TIMESTAMP.search(line[:match.start()])
        interface = INTERFACE.search(message)
        events.append({
            "facility": match.group("facility").upper(), "severity": int(match.group("severity")),
            "event": match.group("event").upper(), "timestamp": timestamp.group(1) if timestamp else None,
            "interface": interface.group(1) if interface else None,
        })
        if len(events) == 20:
            break
    return events
