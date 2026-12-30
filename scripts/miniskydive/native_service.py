"""One loopback Freefall brain per Vivi desktop session."""
import asyncio
import os


async def serve_freefall(cfg, nonce, ready=None):
    from freefall.config import Config
    from freefall.server import Hub, listen, ws_logger
    from freefall.server import session
    from skydive_agent.audio.asr import make_asr

    if len(nonce) < 32:
        raise ValueError("Session proof required")
    options = Config(provider="openai-compatible:" + cfg.llm.model, decider="local",
                     dry_run=False, max_turns=max(1, min(60, cfg.agent.max_steps_per_task)),
                     max_tokens=cfg.llm.action_max_tokens, stt_language=cfg.asr.language)
    options.base_urls["openai-compatible"] = cfg.llm.base_url
    options.base_url("openai-compatible")
    os.environ["OPENAI_COMPATIBLE_API_KEY"] = cfg.llm.api_key_value or "local"
    options.set_key_env("openai-compatible", "OPENAI_COMPATIBLE_API_KEY")
    # Don't send audio to the upstream default provider. Use Vivi's chosen ASR,
    # including the offline recognizer, independently of the vision credential.
    options.stt = "vivi:" + cfg.asr.mode
    asr = make_asr(cfg.asr)

    class Speech:
        name = options.stt

        async def transcribe(self, pcm, rate):
            return (await asr.transcribe(pcm, rate)).text

    original = session.make_stt
    session.make_stt = lambda spec, config: Speech() if spec == options.stt else original(spec, config)
    hub = Hub(options, owner_token=nonce)
    async with listen(hub.websocket, "127.0.0.1", 0, max_size=8 << 20, origins=[None],
                      logger=ws_logger()) as server:
        port = server.sockets[0].getsockname()[1]
        if ready is None:
            print("READY", port, flush=True)
        else:
            ready.set_result(port)
        await asyncio.Future()


class WindowsTasks:
    """Relay goals to the parent that owns and stops the Windows executable."""

    def __init__(self, port):
        self.port = port
        self.loop = asyncio.get_running_loop()
        self.requests = {}
        self.serial = 0

    def receive(self, data):
        def complete():
            future = self.requests.get(data["id"])
            if future and not future.done():
                future.set_result(data)
        self.loop.call_soon_threadsafe(complete)

    async def run(self, goal):
        import json
        from types import SimpleNamespace
        self.serial += 1
        number = self.serial
        future = self.requests[number] = self.loop.create_future()
        print("FREEFALL", json.dumps(dict(id=number, port=self.port, goal=goal)), flush=True)
        try:
            result = await future
            if result["failed"] and not result["denied"]:
                raise RuntimeError("Freefall client failed")
            status = "stopped" if result["denied"] else "done"
            return SimpleNamespace(turns=0, status=status, summary=""), result["replies"]
        finally:
            self.requests.pop(number, None)
            print("FREEFALL", json.dumps(dict(id=number, cancel=True)), flush=True)
