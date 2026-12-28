const SUPABASE_URL = 'https://frwgltlumtjfcxprlicq.supabase.co';
const SUPABASE_KEY = 'sb_publishable_eQTEQhxb0bukPDzERIsqJg_LisOwHN7';

function json(data, status = 200) {
    return Response.json(data, {
        status,
        headers: {
            'Cache-Control': 'no-store'
        }
    });
}

async function getUser(request) {
    const authorization = request.headers.get('Authorization');

    if (!authorization?.startsWith('Bearer ')) {
        return null;
    }

    const response = await fetch(
        `${SUPABASE_URL}/auth/v1/user`,
        {
            headers: {
                apikey: SUPABASE_KEY,
                Authorization: authorization
            }
        }
    );

    if (!response.ok) return null;

    return await response.json();
}

function getDiscordId(user) {
    const discord = user.identities?.find(
        identity => identity.provider === 'discord'
    );

    const id = discord?.identity_data?.sub;

    return id && /^\d{17,20}$/.test(id) ? id : null;
}

async function getEpicPlayer(discordId, env) {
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
        return {
            error: true,
            status: response.status
        };
    }

    const data = await response.json();

    const player = data.users?.find(
        entry => entry.discord?.id === discordId
    );

    return { player };
}

async function rpc(name, parameters, env) {
    const response = await fetch(
        `${SUPABASE_URL}/rest/v1/rpc/${name}`,
        {
            method: 'POST',
            headers: {
                apikey: env.SUPABASE_SECRET_KEY,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(parameters)
        }
    );

    const data = await response.json().catch(() => null);

    return {
        ok: response.ok,
        data
    };
}

async function checkVerification(user, env) {
    const discordId = getDiscordId(user);

    if (!discordId) {
        return json({
            error: 'Connect Discord first'
        }, 403);
    }

    if (
        !env.YUNITE_API_KEY ||
        !env.YUNITE_GUILD_ID ||
        !env.SUPABASE_SECRET_KEY
    ) {
        return json({
            error: 'Server configuration missing'
        }, 503);
    }

    const response = await fetch(
        `${SUPABASE_URL}/rest/v1/epic_verifications?user_id=eq.${encodeURIComponent(user.id)}&select=discord_id,epic_id`,
        {
            headers: {
                apikey: env.SUPABASE_SECRET_KEY
            }
        }
    );

    if (!response.ok) {
        return json({
            error: 'Could not check verification'
        }, 502);
    }

    const verifications = await response.json();
    const saved = verifications[0];

    if (!saved || saved.discord_id !== discordId) {
        return json({
            error: 'Epic verification required'
        }, 403);
    }

    const epic = await getEpicPlayer(discordId, env);

    if (epic.error) {
        return json({
            error: 'Verification service unavailable',
            yuniteStatus: epic.status
        }, 503);
    }

    if (
        !epic.player?.epic?.epicID ||
        epic.player.epic.epicID !== saved.epic_id
    ) {
        return json({
            error: 'Epic verification no longer valid'
        }, 403);
    }

    return null;
}

function validMatchId(id) {
    return typeof id === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const path = url.pathname;

        if (path === '/api/status') {
            return json({
                status: 'online',
                service: 'ZB ZONE API'
            });
        }

        // EPIC GAMES VERIFICATION

        if (path === '/api/verify-epic') {
            if (request.method !== 'POST') {
                return json({
                    error: 'Method not allowed'
                }, 405);
            }

            try {
                const user = await getUser(request);

                if (!user) {
                    return json({
                        error: 'Sign in required'
                    }, 401);
                }

                const discordId = getDiscordId(user);

                if (!discordId) {
                    return json({
                        verified: false,
                        message: 'Connect Discord first'
                    });
                }

                if (
                    !env.YUNITE_API_KEY ||
                    !env.YUNITE_GUILD_ID ||
                    !env.SUPABASE_SECRET_KEY
                ) {
                    return json({
                        error: 'Server configuration missing'
                    }, 503);
                }

                const result = await getEpicPlayer(
                    discordId,
                    env
                );

                if (result.error) {
                    return json({
                        error: 'Yunite request failed',
                        yuniteStatus: result.status
                    }, 502);
                }

                const player = result.player;

                if (
                    !player?.epic?.epicID ||
                    !player?.epic?.epicName
                ) {
                    return json({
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
                    const dbError = await saveResponse
                        .json()
                        .catch(() => ({}));

                    if (dbError.code === '23505') {
                        return json({
                            verified: false,
                            message: 'This Epic or Discord account is already registered.'
                        }, 409);
                    }

                    return json({
                        error: 'Could not save verification'
                    }, 502);
                }

                return json({
                    verified: true,
                    epicName: player.epic.epicName
                });

            } catch {
                return json({
                    error: 'Verification failed'
                }, 500);
            }
        }

        // MATCHMAKING SYSTEM

        if (path.startsWith('/api/matches/')) {
            try {
                const allowedPaths = [
                    '/api/matches/create',
                    '/api/matches/cancel',
                    '/api/matches/list',
                    '/api/matches/join',
                    '/api/matches/ready',
                    '/api/matches/cancel-pending',
                    '/api/matches/current'
                ];

                if (!allowedPaths.includes(path)) {
                    return json({
                        error: 'Not found'
                    }, 404);
                }

                const expectedMethod = [
                    '/api/matches/list',
                    '/api/matches/current'
                ].includes(path) ? 'GET' : 'POST';

                if (request.method !== expectedMethod) {
                    return json({
                        error: 'Method not allowed'
                    }, 405);
                }

                const user = await getUser(request);

                if (!user) {
                    return json({
                        error: 'Sign in required'
                    }, 401);
                }

                if (!env.SUPABASE_SECRET_KEY) {
                    return json({
                        error: 'Server configuration missing'
                    }, 503);
                }

                // LIST AVAILABLE MATCHES

                if (path === '/api/matches/list') {
                    const result = await rpc(
                        'list_open_matches',
                        { p_user_id: user.id },
                        env
                    );

                    if (!result.ok) {
                        return json({
                            error: 'Could not load matches'
                        }, 502);
                    }

                    return json({
                        matches: result.data
                    });
                }

                // GET CURRENT MATCH

                if (path === '/api/matches/current') {
                    const result = await rpc(
                        'get_my_current_match',
                        { p_user_id: user.id },
                        env
                    );

                    if (!result.ok) {
                        return json({
                            error: 'Could not load current match'
                        }, 502);
                    }

                    return json({
                        match: result.data
                    });
                }

                const body = await request.json()
                    .catch(() => null);

                if (!body || typeof body !== 'object') {
                    return json({
                        error: 'Invalid request'
                    }, 400);
                }

                // CREATE MATCH

                if (path === '/api/matches/create') {
                    const formats = ['1V1', '2V2'];

                    const modes = [
                        'Zero Build Realistic',
                        'Zero Build H8',
                        'Zero Build Rapid',
                        'Zero Build Piece Control'
                    ];

                    const title = body.title ?? '';

                    if (
                        !formats.includes(body.format) ||
                        !modes.includes(body.gameMode) ||
                        typeof title !== 'string' ||
                        title.length > 100
                    ) {
                        return json({
                            error: 'Invalid match details'
                        }, 400);
                    }

                    const verificationError =
                        await checkVerification(user, env);

                    if (verificationError) {
                        return verificationError;
                    }

                    const result = await rpc(
                        'create_match',
                        {
                            p_user_id: user.id,
                            p_format: body.format,
                            p_game_mode: body.gameMode,
                            p_title: title.trim()
                        },
                        env
                    );

                    if (!result.ok) {
                        const message = result.data?.message;

                        if (
                            message ===
                            'Maximum of 3 open matches reached'
                        ) {
                            return json({
                                error: message
                            }, 409);
                        }

                        if (message === 'Verification required') {
                            return json({
                                error: message
                            }, 403);
                        }

                        return json({
                            error: 'Could not create match'
                        }, 502);
                    }

                    return json({
                        success: true,
                        matchId: result.data
                    }, 201);
                }

                // VALIDATE MATCH ID

                const matchId = body.matchId;

                if (!validMatchId(matchId)) {
                    return json({
                        error: 'Invalid match ID'
                    }, 400);
                }

                // CANCEL PUBLISHED MATCH

                if (path === '/api/matches/cancel') {
                    const result = await rpc(
                        'cancel_match',
                        {
                            p_user_id: user.id,
                            p_match_id: matchId
                        },
                        env
                    );

                    if (!result.ok) {
                        if (
                            result.data?.message ===
                            'Match cannot be cancelled'
                        ) {
                            return json({
                                error: 'Match cannot be cancelled'
                            }, 409);
                        }

                        return json({
                            error: 'Could not cancel match'
                        }, 502);
                    }

                    return json({ success: true });
                }

                // CLEAN UP EXPIRED MATCHES

                const cleanup = await rpc(
                    'expire_pending_matches',
                    {},
                    env
                );

                if (!cleanup.ok) {
                    return json({
                        error: 'Match service unavailable'
                    }, 503);
                }

                // VERIFY PLAYER BEFORE JOINING

                if (path === '/api/matches/join') {
                    const verificationError =
                        await checkVerification(user, env);

                    if (verificationError) {
                        return verificationError;
                    }
                }

                // JOIN, READY AND CANCEL PENDING

                const functions = {
                    '/api/matches/join': 'join_match',
                    '/api/matches/ready': 'ready_match',
                    '/api/matches/cancel-pending': 'cancel_pending_match'
                };

                const result = await rpc(
                    functions[path],
                    {
                        p_user_id: user.id,
                        p_match_id: matchId
                    },
                    env
                );

                if (!result.ok) {
                    const allowedErrors = [
                        'Match not found',
                        'Match is no longer available',
                        'You cannot join your own match',
                        'Duo system coming soon',
                        'Verification required',
                        'A player already has an ongoing match',
                        'You are not in this match',
                        'Match is not pending',
                        'Match cannot be cancelled'
                    ];

                    const message = result.data?.message;

                    return json({
                        error: allowedErrors.includes(message)
                            ? message
                            : 'Could not process match request'
                    }, allowedErrors.includes(message) ? 409 : 502);
                }

                return json({
                    success: true,
                    status: result.data
                });

            } catch {
                return json({
                    error: 'Matchmaking request failed'
                }, 500);
            }
        }

        // WEBSITE FILES

        return env.ASSETS.fetch(request);
    }
};
