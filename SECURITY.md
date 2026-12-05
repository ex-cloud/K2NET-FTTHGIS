# Security Policy — K2NET FTTH GIS

We take the security of **K2NET FTTH GIS** seriously and welcome responsible, good-faith vulnerability reports from security researchers.

## Reporting a Vulnerability

Please **do not** open public GitHub issues for security vulnerabilities. Report suspected vulnerabilities privately through either of our official channels:

1. **GitHub Private Vulnerability Reporting** *(Recommended)*:  
   https://github.com/ex-cloud/K2NET-FTTHGIS/security/advisories/new
2. **Security Email**:  
   `security@kdua.net`

Machine-readable RFC 9116 metadata is published at:
- `https://system-gis.kdua.net/.well-known/security.txt`
- `https://ops.kdua.net/.well-known/security.txt`

## What to Include

- Affected URL, API endpoint, or component
- Reproducible step-by-step Proof of Concept (PoC) with minimal impact
- Estimated severity (CVSS v3.1) and security impact

## Rules of Engagement (Non-Destructive)

To protect live ISP operations and tenant data, researchers must **not**:
- Conduct Denial of Service (DoS/DDoS), volumetric stress testing, or aggressive automated scanning.
- Access, modify, copy, exfiltrate, or delete real customer or tenant data beyond minimal proof of concept.
- Perform social engineering, phishing, credential stuffing, or physical attacks.
- Disclose vulnerabilities publicly prior to coordinated remediation.

## Target Response SLA

| Severity | CVSS v3.1 | Initial Acknowledgement | Target Remediation |
|---|---|---|---|
| **P1 Critical** | `9.0 – 10.0` | `≤ 4 hours` | `≤ 24 hours` |
| **P2 High** | `7.0 – 8.9` | `≤ 24 hours` | `≤ 72 hours` |
| **P3 Medium** | `4.0 – 6.9` | `≤ 72 hours` | `≤ 14 days` |
| **P4 Low** | `0.1 – 3.9` | `≤ 7 days` | `≤ 30 days` |

## Safe Harbor

K2NET will not pursue legal action against researchers who conduct security research in good faith, comply with this policy, avoid privacy violations or service disruption, and allow reasonable time for remediation before any public disclosure.
