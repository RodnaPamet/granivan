"""MCP over stdio and TCP for the broker services (Steps 1a, 1a2): framing, transports,
server, client, the classification and pin gates, and the broker contract on top of them.

No MCP library: JSON-RPC 2.0 is written by hand (G33). The framework is broker-neutral
(``jsonrpc``, ``transport``, ``classify``, ``pins``, ``server``, ``client``); ``broker``
binds it to the broker contract's pins and models. Its TypeScript twin is
packages/core/src/mcp; both follow one wire spec.
"""
