# Reporting a security issue

Use GitHub's private vulnerability reporting option under **Security** if available. If that option is unavailable, use an existing private channel or open an issue asking for a private contact method. Leave out vulnerability details, reproduction steps and sensitive material from public issues. The GitHub noreply address is for attribution only.

Include the Echo version, OS, provider type and steps using synthetic writing. Omit API keys, session tokens, private endpoint addresses, personal manuscripts and unredacted logs or screenshots. If credentials were exposed, revoke them with the provider.

## Testing

CI uses offline fixtures. For an optional billable integration check, build first, set `ECHO_ALLOW_LIVE=1` and inject a dedicated disposable `ECHO_LIVE_API_KEY` into the test process only. Run `node tests/live.mjs openai-key` or choose another named API provider. The test submits synthetic text to its default endpoint. It does not support personal ChatGPT sessions or arbitrary remote URLs. Temporary profile cleanup runs on normal completion and exceptions. A forced process termination can leave temporary data behind.
