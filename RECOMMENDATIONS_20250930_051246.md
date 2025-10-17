# Recommendations – 2025-09-30 05:12:46 UTC

- Add automated tests (unit and contract) for the MCP server to verify JSON-RPC flows and Firecrawl API interactions with mocked responses.
- Integrate the MCP server into CI workflows to build the Docker image and run `npm run lint` on every pull request.
- Consider publishing the generated Docker image to GitHub Container Registry in addition to Docker Hub for redundancy.
- Explore packaging the MCP server as an npm library so other projects can embed it without running a standalone service.
