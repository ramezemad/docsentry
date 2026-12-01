# Brightwater Analytics: Security Handbook

Version 2.0. Owner: Security team. Questions go to #security in chat.

## Accounts and passwords

Every account uses single sign-on through the company identity provider. Multi-factor authentication is mandatory, and the only accepted second factors are hardware security keys and the company authenticator app. SMS codes are not allowed because SIM-swap attacks make them unreliable.

Passwords must be at least 14 characters. We do not force periodic password changes; you change your password only when there is a sign of compromise. Use the company password manager for any credential that is not covered by single sign-on.

## Handling customer data

Customer datasets are classified as Confidential. They may only be stored in the production data warehouse in the EU region, never on laptops, in personal cloud storage or in chat. Analysts who need a sample for development must use the synthetic data generator, not a copy of real data.

Access to production data is granted per project and expires automatically after 90 days unless the data owner renews it.

## Reporting incidents

If you suspect a security incident, such as a phishing email you clicked, a lost laptop, or data sent to the wrong person, report it immediately to security@brightwater.example or page the on-call engineer through the incident tool. Do not try to investigate on your own. The security team acknowledges reports within 30 minutes during core hours and within 2 hours otherwise.

Reporting a mistake quickly is never punished. Hiding one is.

## Using AI tools

Approved AI assistants may be used with Internal data. Confidential customer data must never be pasted into any AI tool, including approved ones, unless the tool is listed as approved for Confidential data on the security wiki. Today no tool has that approval.
