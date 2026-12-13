# Security and privacy

## Personal data

bank-parser processes files entirely locally. It makes no network requests, collects no data and stores nothing.

When contributing to this project:

- Do not share real statements, screenshots or `bank-parser inspect` output **without anonymizing them**. That means names, IBANs, account and card numbers, national ID numbers (TCKN), addresses, phone numbers, merchant names and amounts.
- If you share personal data by mistake, edit the issue or comment right away and tell the maintainers. Data that has entered commit history requires the history to be rewritten.

## Reporting a vulnerability

bank-parser parses untrusted files. Report vulnerabilities that a malicious file can trigger, such as crashes, excessive memory or CPU use, or code execution, **privately** through GitHub's "Report a vulnerability" feature (Security → Advisories), **not** as a public issue.

Include the affected version, a **synthetic** file that reproduces the problem, and the expected and actual behavior. We aim to respond within a few days.

## Supported versions

Before 1.0, only the latest release receives security fixes.
