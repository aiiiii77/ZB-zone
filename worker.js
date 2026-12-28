// ZB ZONE Backend API

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname === '/api/status') {
            return Response.json({
                status: 'online',
                service: 'ZB ZONE API'
            });
        }

        return env.ASSETS.fetch(request);
    }
};
