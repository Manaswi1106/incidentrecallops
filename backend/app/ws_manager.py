import asyncio
from typing import Any, Optional
from fastapi import WebSocket


class WebSocketManager:
    """Manages active WebSocket connections for live incident updates and timeline streaming."""

    def __init__(self) -> None:
        self.active_connections: dict[str, set[WebSocket]] = {}
        self._loop: Optional[asyncio.AbstractEventLoop] = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def connect(self, channel: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.setdefault(channel, set()).add(websocket)

    def disconnect(self, channel: str, websocket: WebSocket) -> None:
        if channel in self.active_connections:
            self.active_connections[channel].discard(websocket)
            if not self.active_connections[channel]:
                del self.active_connections[channel]

    async def broadcast(self, channel: str, event: dict[str, Any]) -> None:
        targets = list(self.active_connections.get(channel, set())) + list(
            self.active_connections.get("global", set())
        )
        dead: list[tuple[str, WebSocket]] = []
        for ws in set(targets):
            try:
                await ws.send_json(event)
            except Exception:
                for ch, conns in self.active_connections.items():
                    if ws in conns:
                        dead.append((ch, ws))
        for ch, ws in dead:
            self.disconnect(ch, ws)

    def broadcast_sync(self, channel: str, event: dict[str, Any]) -> None:
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(self.broadcast(channel, event))
            return
        except RuntimeError:
            pass
        if self._loop and self._loop.is_running():
            asyncio.run_coroutine_threadsafe(self.broadcast(channel, event), self._loop)


ws_manager = WebSocketManager()
