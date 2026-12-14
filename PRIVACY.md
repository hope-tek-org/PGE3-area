# Personal data inventory

| Data | Purpose | Location | Retention |
|---|---|---|---|
| Email | Sign in | `users.email` | Until account deletion |
| Password (argon2 hash) | Sign in | `users.passwordHash` | Until account deletion |
| Account creation date | Account management | `users.createdAt` | Until account deletion |
| Service tokens (AES-256-GCM) | Act on the user's behalf | `connections` | Until account deletion or disconnection from the service |
| Workflows (name, city, repository, texts) | Run automations | `workflows` | Until workflow or account deletion |
| Execution records (outputs, errors, issue links) | History, no duplicate events | `workflow_runs` | `RUN_RETENTION_DAYS` (30), purged hourly. Also until workflow or account deletion |
| Server logs (workflow ids, errors; database errors may include values) | Debugging | Container logs | Until the container is recreated |

## Third parties

We send the following information to third parties:
- GitHub: issue content, with the user's token.

Once workflows reach third party nodes, we cannot guarantee the discretion of your data. We encourage you to find and read the privacy policies of each service.

## User rights

- Access and export: `GET /account/export`. Password hash and tokens are left out.
- Deletion: `DELETE /account`. Removes every row above; nothing is deliberately kept in the database.
- Tokens are destroyed, not revoked at the provider: the user revokes them in GitHub settings.

## Backups

No backup is made as of today.

For any future backup: destroy it after 7 days, so deleted data disappears within 7 days. Restoring one can bring back accounts deleted since it was made.
