"""Use the bundled console with an explicitly selected MiniSkydive service."""
import asyncio
from urllib.parse import urlsplit

import httpx
import websockets
from starlette.applications import Starlette
from starlette.responses import HTMLResponse, Response
from starlette.routing import Route, WebSocketRoute
from skydive_agent.api import server


def external_console(endpoint):
    url = urlsplit(endpoint)
    local = url.hostname in ("127.0.0.1", "::1", "localhost")
    if (url.scheme not in (("ws", "wss") if local else ("wss",))
            or not url.hostname or url.username or url.password or url.query
            or url.fragment or url.path != "/v1/session"):
        raise ValueError("Use a MiniSkydive WebSocket endpoint ending in /v1/session")
    origin = ("https://" if url.scheme == "wss" else "http://") + url.netloc

    async def console(request):
        return HTMLResponse(server.CONSOLE_HTML)

    async def device(request):
        image = request.url.path.endswith(".jpg")
        async with httpx.AsyncClient(trust_env=False, timeout=10) as http:
            response = await http.request(request.method, origin + request.url.path,
                                          params=request.query_params, content=await request.body(),
                                          headers={"content-type": "application/json"})
        return Response(response.content, status_code=response.status_code,
                        media_type="image/jpeg" if image else "application/json",
                        headers={"X-Content-Type-Options": "nosniff"})

    async def session(ws):
        await ws.accept()
        async with websockets.connect(endpoint, open_timeout=10, max_size=16 << 20) as peer:
            async def forward():
                while True:
                    event = await ws.receive()
                    if event["type"] == "websocket.disconnect":
                        return
                    await peer.send(event["text"] if event.get("text") is not None else event["bytes"])

            async def backward():
                async for value in peer:
                    if isinstance(value, str):
                        await ws.send_text(value)
                    else:
                        await ws.send_bytes(value)

            tasks = [asyncio.create_task(forward()), asyncio.create_task(backward())]
            try:
                await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
                await ws.close()

    return Starlette(routes=[Route("/console", console), Route("/v1/device", device, methods=["GET", "POST"]),
                             Route("/v1/device/screenshot.jpg", device), WebSocketRoute("/v1/session", session)])
