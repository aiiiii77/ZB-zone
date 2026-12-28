const SUPABASE_URL = 'https://frwgltlumtjfcxprlicq.supabase.co';
const SUPABASE_KEY = 'sb_publishable_eQTEQhxb0bukPDzERIsqJg_LisOwHN7';

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname === '/api/status') {
            return Response.json({
                status: 'online',
                service: 'ZB ZONE API'
            });
        }

        if (url.pathname === '/api/verify-epic') {
            if (request.method !== 'POST') {
                return Response.json(
                    { error: 'Method not allowed' },
                    { status: 405 }
                );
            }

            try {
                const authorization =
                    request.headers.get('Authorization');

                if (!authorization?.startsWith('Bearer ')) {
                    return Response.json(
                        { error: 'Sign in required' },
                        { status: 401 }
                    );
                }

                const authResponse = await fetch(
                    `${SUPABASE_URL}/auth/v1/user`,
                    {
                        headers: {
                            apikey: SUPABASE_KEY,
                            Authorization: authorization
                        }
                    }
                );

                if (!authResponse.ok) {
                    return Response.json(
                        { error: 'Invalid session' },
                        { status: 401 }
                    );
                }

                const user = await authResponse.json();

                const discord = user.identities?.find(
                    identity => identity.provider === 'discord'
                );

                const discordId = discord?.identity_data?.sub;

                if (!discordId || !/^\d{17,20}$/.test(discordId)) {
                    return Response.json({
                        verified: false,
                        message: 'Connect Discord first'
                    });
                }

                if (
                    !env.YUNITE_API_KEY ||
                    !env.YUNITE_GUILD_ID ||
                    !env.SUPABASE_SECRET_KEY
                ) {
                    return Response.json(
                        { error: 'Server configuration missing' },
                        { status: 503 }
                    );
                }

                const response = await fetch(
                    `https://yunite.xyz/api/v3/guild/${env.YUNITE_GUILD_ID}/registration/links`,
                    {
                        method: 'POST',
                        headers: {
                            'Y-Api-Token': env.YUNITE_API_KEY,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            type: 'DISCORD',
                            userIds: [discordId]
                        })
                    }
                );

                if (!response.ok) {
                    return Response.json({
                        error: 'Yunite request failed',
                        yuniteStatus: response.status
                    }, { status: 502 });
                }

                const data = await response.json();

                const player = data.users?.find(
                    entry => entry.discord?.id === discordId
                );

                if (
                    !player?.epic?.epicID ||
                    !player?.epic?.epicName
                ) {
                    return Response.json({
                        verified: false,
                        message: 'Epic Games account not linked'
                    });
                }

                const saveResponse = await fetch(
                    `${SUPABASE_URL}/rest/v1/epic_verifications?on_conflict=user_id`,
                    {
                        method: 'POST',
                        headers: {
                            apikey: env.SUPABASE_SECRET_KEY,
                            'Content-Type': 'application/json',
                            Prefer: 'resolution=merge-duplicates,return=minimal'
                        },
                        body: JSON.stringify({
                            user_id: user.id,
                            discord_id: discordId,
                            epic_id: player.epic.epicID,
                            epic_name: player.epic.epicName,
                            verified_at: new Date().toISOString()
                        })
                    }
                );

                if (!saveResponse.ok) {
                    const dbError = await saveResponse.json()
                        .catch(() => ({}));

                    if (dbError.code === '23505') {
                        return Response.json({
                            verified: false,
                            message: 'This Epic or Discord account is already registered.'
                        }, { status: 409 });
                    }

                    return Response.json({
                        error: 'Could not save verification'
                    }, { status: 502 });
                }

                return Response.json({
                    verified: true,
                    epicName: player.epic.epicName
                }, {
                    headers: {
                        'Cache-Control': 'no-store'
                    }
                });

            } catch {
                return Response.json(
                    { error: 'Verification failed' },
                    { status: 500 }
                );
            }
        }

        return env.ASSETS.fetch(request);
    }
};
