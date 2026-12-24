# Instagram Free Reel Automation MCP

A free, self-hosted **Instagram MCP server** for Reel scheduling. This Instagram automation tool uses Node.js and SQLite. Ask a local assistant to prepare a caption and a posting time. Review the exact draft in your terminal, then let a Node.js worker publish through Meta's Instagram API and verify the resulting Reel.

[Interactive guide](https://jamshi200.github.io/instagram-free-reel-automation-mcp/) · [Meta API reference](https://www.postman.com/meta/instagram/collection/6yqw8pt/instagram-api) · [MCP specification](https://modelcontextprotocol.io/specification/2025-06-18)

**Experimental v0.1 • MIT • Node.js 24 • SQLite • zero npm dependencies**  
The default queue is offline. This release was tested locally without posting to Instagram. Standard Reels only. Trial parameters are rejected.

## How do I try it for free?

Upgrading from instagram-reels-mcp? The private state directory keeps its original name to preserve your queue. Update the Git remote and any local paths you moved.

Install [Node.js 24](https://nodejs.org/), then run:

~~~sh
git clone https://github.com/jamshi200/instagram-free-reel-automation-mcp.git
cd instagram-free-reel-automation-mcp
node --test server.test.mjs
node server.mjs check
~~~

Expect "Offline demo" with IG_LIVE unset. For Codex CLI run `codex mcp add reels -- node /absolute/path/to/server.mjs`. For another local stdio MCP host, adapt this configuration:

~~~json
{"mcpServers":{"reels":{"command":"node","args":["/absolute/path/to/server.mjs"]}}}
~~~

Ask your assistant to call **reels_draft** with:

~~~json
{"url":"https://example.org/demo.mp4","caption":"A quiet morning by the lake. #Nature","at":"2099-01-01T12:00:00Z","ai":false}
~~~

Replace the example date with a UTC time two minutes ahead. The URL is a placeholder. Use the returned job ID in place of 1.

~~~sh
node server.mjs show 1
node server.mjs approve 1 demo
node server.mjs worker
~~~

After the due time, call **reels_status** in your client. Expect simulated. Stop the worker with Ctrl+C. Use `node server.mjs cancel 1` before a queued job starts. For periodic execution, `node server.mjs once` processes at most one due job.

## How does automatic posting work?

1. **Draft.** The MCP process accepts a public HTTPS MP4 URL without query parameters, a caption including hashtags, UTC time and an explicit AI flag. Use original, rights-cleared videos with immutable URLs. Meta fetches the file from your host.
2. **Review.** Inspect the actual video, account, timestamp (Unix milliseconds), disclosure and caption with show. Only approve from a trusted terminal. Keep shell access and the token away from untrusted agents. An agent with shell access can bypass this separation.
3. **Schedule.** SQLite stores the queue outside the repository under ~/.instagram-reels-mcp. Run the worker continuously on an awake computer. It checks every 15 seconds while idle and processes serially. Allow extra time for processing. Jobs more than 15 minutes late enter review in live mode.
4. **Publish.** The worker checks the account, creates a REELS container with share_to_feed=false, waits for FINISHED, publishes once and reads back the media ID, product type and permalink. A standard Reel can still be public.
5. **Measure.** Call **reels_insights** with the numeric local job ID after verification for views, reach, likes, comments, shares and saves where supported.

## How do I connect an Instagram professional account?

Use [Meta's Instagram Login setup](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/) for a professional account. Configure an authorized redirect, complete OAuth through Meta, and exchange the authorization code server-side for a long-lived user token. Check app roles, review requirements and Graph v25.0 availability for your account. This project expects an existing token and does not implement OAuth or automatic renewal.

- Request instagram_business_basic and instagram_business_content_publish. Add instagram_business_manage_insights only for analytics.
- Save the token alone in an owner-only file outside the checkout. Set **IG_TOKEN_FILE** to its absolute path for the worker and check command. Set **IG_ACCOUNT_ID** to the numeric Instagram user_id and **IG_LIVE=1** in each live process. Restart the MCP host with the same account and state directory. The drafting process needs no token unless it reads insights.
- Run `node server.mjs check` and confirm the returned username before drafting. This is a read-only request. Refresh the token securely through Meta before expiration and replace the file. Never send tokens to an assistant, issue tracker or GitHub.
- Live and demo queues are separate. Review a new live draft, then use `node server.mjs approve JOB_ID ACCOUNT_ID` and start the live worker. Protect the local database, which contains plaintext captions and media URLs. IG_STATE_DIR overrides the private directory.

## Can this prevent duplicate Reels?

Each account database reserves a normalized URL once, even after cancellation. A conditional SQLite update claims each job once. Identical files at different URLs, separate databases and external schedulers are outside this protection. Check other queues before approval. A crash may leave processing, and ambiguous failures enter review. Check Instagram and the saved media ID manually before considering another upload. There is no automatic retry.

## Can I use ChatGPT or Docker?

This server speaks local stdio. Cloud ChatGPT requires a compatible authenticated remote MCP service. GitHub Pages only serves the guide. Never expose a publishing worker publicly. For a disposable offline Docker check run `docker build -t reels-mcp .` then `docker run --rm reels-mcp check`. Persistent deployments need a private writable volume shared by the worker and client.

## How should I plan 60 Reels per month?

For a 30-day month, try two distinct videos daily. Compare noon and 8 pm New York time as hypotheses, convert each date with daylight saving in mind, and adjust using account insights. Check Meta's current publishing limits before scheduling. The worker does not enforce platform quotas. Hosting, connectivity and third-party AI clients may cost money.

## Contributing

Run the offline test before opening a pull request. Include a minimal synthetic example and expected job state. Never submit account data. Inspired by [Node2Flow Instagram MCP Community](https://github.com/node2flow-th/instagram-mcp-community). Independent implementation, unaffiliated with Meta or OpenAI.
