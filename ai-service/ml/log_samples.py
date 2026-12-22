"""Hand-written benign lab log examples grouped before fitting."""

DATASET = "curated-lab-log-examples-v1"
EXAMPLES = {
    "link": (
        (
            "%LINK-3-UPDOWN: Interface Fa0/1 changed state to down",
            "%LINEPROTO-5-UPDOWN: Line protocol on Interface Gi0/2 changed state to down",
            "Interface Gi1/0/13 is administratively down, line protocol is down",
            "ethernet carrier lost on uplink port",
            "link state flapping on edge interface",
            "physical link restored on ethernet trunk",
        ),
        ("bond0 member eth2 lost carrier again", "%LINK-5-CHANGED: Interface Gi1/1 changed state to administratively down"),
        ("Gi2/0/19 is down, line protocol is down", "switch port reports loss of signal and no carrier",
         "%LINEPROTO-5-UPDOWN: line protocol on Interface Te0/4 changed state to up"),
    ),
    "routing": (
        (
            "%OSPF-5-ADJCHG: Neighbor 10.2.1.9 changed from FULL to DOWN",
            "BGP session restarted following hold timer expiration",
            "static route next hop is unreachable",
            "route withdrawn from routing table",
            "EIGRP adjacency reset to peer address",
            "OSPF neighbor adjacency stuck in EXSTART",
        ),
        ("BGP peer changed state from established to idle", "destination prefix removed after next-hop failure"),
        ("OSPF dead timer expired on backbone neighbor", "routing update withdrawn for downstream subnet",
         "EIGRP neighbor relationship was reestablished on branch router"),
    ),
    "vlan": (
        (
            "%CDP-4-NATIVE_VLAN_MISMATCH: Native VLAN mismatch discovered on trunk",
            "incoming tagged frame dropped because VLAN is not allowed on trunk",
            "access port assigned to wrong VLAN",
            "VTP database not propagated between switches",
            "trunk allowed VLAN list differs across peers",
            "unexpected untagged packet on VLAN uplink",
        ),
        ("switchport access vlan 42 is missing from database", "802.1Q tag rejected on trunk link"),
        ("ingress frame discarded for unknown 802.1Q VLAN", "native VLAN IDs disagree on the aggregation trunk",
         "VTP update rejected due to domain mismatch"),
    ),
    "dhcp": (
        (
            "DHCPDISCOVER received but pool has no free leases",
            "%DHCPD-4-PING_CONFLICT: DHCP address conflict detected",
            "dhcp relay could not forward client broadcast",
            "DHCPOFFER message dropped on client subnet",
            "address lease expired and renew was unanswered",
            "DHCP server reports scope exhausted",
        ),
        ("DHCP client timed out waiting for an offer", "IP helper relayed DHCP request to the wrong scope"),
        ("DHCP pool exhausted after allocating all available addresses", "DHCPREQUEST retransmitted with no response from server",
         "address assignment failed because the lease database is full"),
    ),
    "authentication": (
        (
            "%DOT1X-5-FAIL: Authentication failed on access port",
            "RADIUS access reject for wireless station",
            "authentication server did not reply before timeout",
            "802.1X supplicant credentials were rejected by server",
            "TACACS login authentication rejected by policy",
            "EAP authentication failed on access switch",
        ),
        ("RADIUS accounting works but authentication requests are rejected", "TACACS server unavailable during login authorization"),
        ("802.1X authentication request timed out for endpoint", "EAP response rejected during wireless association",
         "RADIUS returned Access-Reject for switch port login"),
    ),
    "normal": (
        (
            "system clock synchronized successfully",
            "configuration archive saved",
            "scheduled health check completed successfully",
            "nightly backup finished without error",
            "inventory service reports normal operating status",
            "maintenance task completed on schedule",
        ),
        ("NTP time synchronization completed successfully", "periodic inventory snapshot saved to disk"),
        ("scheduled configuration backup saved successfully", "inventory scan completed on schedule",
         "system time synchronized with the configured time source"),
    ),
}


def split(index):
    return [(line, label) for label, partitions in EXAMPLES.items() for line in partitions[index]]
