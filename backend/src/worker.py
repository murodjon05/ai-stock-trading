from workers import WorkerEntrypoint, asgi

from app import app
from services.trading.scheduler import run_scheduled_cycle


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        return await asgi.fetch(app, request, self.env, self.ctx)

    async def scheduled(self, controller, env=None, ctx=None):
        await run_scheduled_cycle(env or self.env, controller)
