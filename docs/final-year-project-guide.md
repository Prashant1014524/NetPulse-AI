# Final-Year Project Guide

## Project title

**NetPulse AI: Evidence-Based Cisco Network Troubleshooting with Human Review**

## Problem statement

Students and junior network operators often have to connect raw Cisco IOS command output and syslog messages to likely causes and safe next checks. This project turns practice cases or pasted simulator output into an explainable diagnosis, while keeping suggested configuration changes under human control.

## Objectives

1. Provide a searchable library of Cisco troubleshooting cases.
2. Run deterministic rules over evidence and combine those findings with an optional Groq-generated explanation.
3. Show evidence, confidence, suggested checks, and remediation steps separately.
4. Record human approve/correct/reject decisions for review and audit.
5. Demonstrate a supervised change flow in an isolated, browser-only lab.
6. Run consistently through Docker Compose with MongoDB and optional Redis.

## System boundaries

- Input is bundled cases or Cisco CLI/syslog text pasted or uploaded as `.txt`, `.log`, `.cfg`, or `.out`.
- Packet Tracer can produce the simulated evidence, but `.pkt` files are not parsed automatically.
- Groq is optional. When unavailable, deterministic/offline fallback behavior is labeled in the result.
- No router connection exists. The approval lab changes only its own in-browser scenario state.
- Review and audit records persist to MongoDB when connected and use durable JSON files if MongoDB is unavailable.

## Architecture and data flow

```text
React + TypeScript
  ├─ case library ──> Express API ──> MongoDB
  ├─ pasted/uploaded IOS text ──> deterministic log rules
  │                                  └─> optional Groq API
  ├─ case diagnosis ──> Python rule checker + Groq/demo fallback
  └─ human review ──> MongoDB or durable JSON fallback + audit record

Redis caches rule findings and successful AI diagnoses; it is optional.
Docker Compose runs the app, MongoDB, and Redis with persistent volumes.
```

## Evaluation plan

Do not describe reviewer approval share as model accuracy. Create a labeled evaluation sheet before the presentation and record actual runs. Include at least one scenario per supported category, plus malformed input and provider-unavailable cases.

| Field | What to record |
|---|---|
| Scenario ID | Case or Packet Tracer lab identifier |
| Ground-truth cause | Cause established from the scenario setup |
| Result mode | Groq model or offline fallback |
| Cause assessment | Correct, partially correct, or incorrect |
| Evidence assessment | Whether the explanation cites supplied evidence |
| Command safety | Whether commands are relevant and require human review |
| Latency | Time from submit to displayed result |
| Notes | Any unsupported command or model/provider error |

Report the number of runs, correctness counts, and limitations. Do not claim general network diagnostic accuracy from a small classroom set; state that these are results on the evaluated scenarios only.

## Demo acceptance checklist

- Docker Compose starts the app and its dependencies; `/api/health` reports MongoDB, Redis, and configured AI mode accurately.
- All practice cases load with the API online.
- A Groq diagnosis shows `mode: ai` and the model; an offline result is clearly labeled.
- A Packet Tracer OSPF lab can be reproduced and its text output accepted by the Live Troubleshooter.
- A review is visible in history and survives an app/container restart when MongoDB is connected.
- The approval lab records approve/verify/reset interactions without sending commands to a router.
- API key and sensitive network details are not shown in the UI, logs, screenshots, or repository.

## Limitations and future work

- Packet Tracer `.pkt` binary parsing and direct simulator integration are out of scope; text output is handed off manually.
- There is no user login or role-based access control. Keep the educational deployment private.
- Model output can be wrong. Human review remains necessary, and suggested commands are not automatically applied.
- Formal accuracy results require a separately labeled dataset and a larger, repeatable evaluation.
- Further work could add authentication, role separation, structured benchmark reporting, and a supported simulator export/integration if one becomes available.
