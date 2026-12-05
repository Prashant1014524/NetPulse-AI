# Packet Tracer Lab: OSPF Neighbor Loss

This lab creates a small Cisco Packet Tracer topology, captures real CLI output from the simulation, and feeds that text to NetPulse. The handoff is manual: NetPulse does not open or parse Packet Tracer `.pkt` files.

## Topology

Add two Cisco 1941 routers and connect `R1 GigabitEthernet0/0` to `R2 GigabitEthernet0/0` with Packet Tracer's Auto-Connect tool. If your router model uses different interface names, substitute the displayed names in the commands.

```text
R1 G0/0 10.0.0.1/30  ─────────  10.0.0.2/30 G0/0 R2
                     OSPF area 0
```

## Configure the baseline

On R1:

```text
enable
configure terminal
hostname R1
interface gigabitEthernet 0/0
ip address 10.0.0.1 255.255.255.252
no shutdown
router ospf 1
router-id 1.1.1.1
network 10.0.0.0 0.0.0.3 area 0
end
```

On R2, use `10.0.0.2` and router ID `2.2.2.2`:

```text
enable
configure terminal
hostname R2
interface gigabitEthernet 0/0
ip address 10.0.0.2 255.255.255.252
no shutdown
router ospf 1
router-id 2.2.2.2
network 10.0.0.0 0.0.0.3 area 0
end
```

Wait for adjacency to form, then run on each router:

```text
show ip ospf neighbor
show ip ospf interface gigabitEthernet 0/0
show ip interface brief
```

The neighbor should reach `FULL` before you inject a fault.

## Inject a hello-loss fault

The closest reproducible Packet Tracer simulation of the sample dead-timer incident is to block OSPF packets entering R2 after the neighbor is `FULL`. OSPF uses IP protocol 89. On R2:

```text
configure terminal
access-list 101 deny 89 any any
access-list 101 permit ip any any
interface gigabitEthernet 0/0
ip access-group 101 in
end
```

Wait at least the configured dead interval (40 seconds with the common Ethernet defaults). Then collect:

```text
show ip ospf neighbor
show ip ospf interface gigabitEthernet 0/0
show ip interface brief
show access-lists 101
show logging
```

Packet Tracer's supported syslog output varies by router model and version. If `show logging` has no OSPF event, the neighbor/interface outputs still provide useful evidence. A timer mismatch is another useful experiment, but may report a hello-parameter mismatch instead of the exact dead-timer message.

## Send the evidence to NetPulse

1. Open **Live Troubleshooter**.
2. Enter the symptom, for example: `R1 and R2 lost their OSPF neighbor relationship.`
3. Paste the collected router output, or save it as UTF-8 `.txt` and use **Load saved Cisco output**.
4. Click **Run AI Diagnostic Analysis**.
5. Check the result mode. `Groq API · <model>` means Groq answered. `Offline rule fallback` means the built-in rule analysis answered instead.
6. Compare the diagnosis against the Packet Tracer evidence and your expected cause. Do not paste passwords, API keys, or private production data.

## Restore the topology

On R2:

```text
configure terminal
interface gigabitEthernet 0/0
no ip access-group 101 in
end
no access-list 101
```

Wait for `show ip ospf neighbor` to return to `FULL`. If you used a timer-mismatch experiment, restore matching values at both ends or remove the overrides with `no ip ospf hello-interval` and `no ip ospf dead-interval` under the interface.

## What this lab demonstrates

- Packet Tracer produces simulated IOS evidence for the troubleshooting workflow.
- NetPulse combines a deterministic rule result with an optional Groq explanation.
- The engineer checks the recommendation and the simulator's state manually.
- NetPulse does not control the Packet Tracer topology or configure real routers.

Cisco documents the requirement for matching hello/dead timers and the neighbor timeout behavior in its [OSPF neighbor troubleshooting guide](https://www.cisco.com/c/en/us/support/docs/ip/open-shortest-path-first-ospf/13699-29.html).
