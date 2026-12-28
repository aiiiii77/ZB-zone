const SUPABASE_URL = 'https://frwgltlumtjfcxprlicq.supabase.co';
const SUPABASE_KEY = 'sb_publishable_eQTEQhxb0bukPDzERIsqJg_LisOwHN7';

function json(data, status = 200) {
    return Response.json(data, {
        status,
        headers: { 'Cache-Control': 'no-store' }
    });
}

async function fetchUser(request) {
    const authorization = request.headers.get('Authorization');

    if (!authorization?.startsWith('Bearer ')) return null;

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
        return json({ error: 'Connect Discord first' }, 403);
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

function matchError(result) {
    const allowedErrors = [
        'Match not found',
        'Match is no longer available',
        'You cannot join your own match',
        'Duo system coming soon',
        'Verification required',
        'A player already has an ongoing match',
        'You are not in this match',
        'Match is not pending',
        'Match cannot be cancelled',
        'Match is not active',
        'Invalid result',
        'Result already submitted',
        'Invalid player count',
        'Unsupported match format',
        'Invalid cancellation vote',
        'A result has already been submitted',
        'No cancellation request',
        'Invalid message',
        'You are sending messages too fast',
        'Chat access denied',
        'Match has not started',
        'Maximum of 3 open matches reached'
    ];

    const message = result.data?.message;

    return json({
        error: allowedErrors.includes(message)
            ? message
            : 'Could not process match request'
    }, allowedErrors.includes(message) ? 409 : 502);
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const path = url.pathname;

        // API STATUS

        if (path === '/api/status') {
            return json({
                status: 'online',
                service: 'ZB ZONE API'
            });
        }

        // EPIC VERIFICATION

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

        // PLAYERS CANNOT DECLARE RESULTS

        if (path === '/api/matches/report-result') {
            return json({
                error: 'Only administrators can resolve matches'
            }, 403);
        }

        // ADMIN AND REVIEW API

        if (
            path.startsWith('/api/admin/') ||
            path === '/api/matches/request-review'
        ) {
            try {
                const routes = {
                    '/api/admin/role': 'GET',
                    '/api/admin/matches': 'GET',
                    '/api/admin/messages': 'GET',
                    '/api/admin/resolve': 'POST',
                    '/api/admin/cancel': 'POST',
                    '/api/admin/send-message': 'POST',
                    '/api/admin/staff': 'GET',
                    '/api/admin/find-player': 'GET',
                    '/api/admin/set-admin': 'POST',
                    '/api/matches/request-review': 'POST'
                };

                const method = routes[path];

                if (!method) {
                    return json({ error: 'Not found' }, 404);
                }

                if (request.method !== method) {
                    return json({ error: 'Method not allowed' }, 405);
                }

                const user = await getUser(request);

                if (!user?.id) {
                    return json({ error: 'Sign in required' }, 401);
                }

                if (!env.SUPABASE_SECRET_KEY) {
                    return json({
                        error: 'Server configuration missing'
                    }, 503);
                }

                const body = method === 'POST'
                    ? await request.json().catch(() => null)
                    : null;

                if (method === 'POST' && (
                    !body ||
                    typeof body !== 'object' ||
                    Array.isArray(body)
                )) {
                    return json({ error: 'Invalid request' }, 400);
                }

                // REQUEST REVIEW

                if (path === '/api/matches/request-review') {
                    if (!validMatchId(body.matchId)) {
                        return json({ error: 'Invalid match ID' }, 400);
                    }

                    const result = await rpc(
                        'request_match_review',
                        {
                            p_user_id: user.id,
                            p_match_id: body.matchId
                        },
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return json({
                        success: true,
                        status: result.data
                    });
                }

                // STAFF PERMISSIONS

                const staff = await rpc(
                    'get_my_staff_role',
                    { p_user_id: user.id },
                    env
                );

                if (!staff.ok) {
                    return json({
                        error: 'Could not check permissions'
                    }, 502);
                }

                const role = ['owner', 'admin'].includes(staff.data)
                    ? staff.data
                    : null;

                if (path === '/api/admin/role') {
                    return json({ role });
                }

                if (!role) {
                    return json({ error: 'Admin access required' }, 403);
                }

                function adminError(result) {
                    const message = result.data?.message;

                    const allowed = [
                        'Match not found',
                        'Chat unavailable',
                        'Match cannot be resolved',
                        'You cannot resolve your own match',
                        'Invalid winning team',
                        'A valid reason is required',
                        'Invalid player count',
                        'Missing player profiles',
                        'Unsupported match format',
                        'Invalid filter',
                        'Invalid offset'
                    ];

                    if (message === 'Admin access required') {
                        return json({ error: message }, 403);
                    }

                    return allowed.includes(message)
                        ? json({ error: message }, 409)
                        : json({ error: 'Admin request failed' }, 502);
                }

                // SEND STAFF MESSAGE
if (path === '/api/admin/cancel') {

    if (
        !validMatchId(body.matchId) ||
        typeof body.reason !== 'string' ||
        body.reason.trim().length === 0 ||
        body.reason.trim().length > 500
    ) {
        return json({
            error: 'Invalid cancellation details'
        }, 400);
    }

    const result = await rpc(
        'admin_cancel_match',
        {
            p_admin_id: user.id,
            p_match_id: body.matchId,
            p_reason: body.reason.trim()
        },
        env
    );

    if (!result.ok) {

        const message = result.data?.message;

        if (message === 'Admin access required') {
            return json({ error: message }, 403);
        }

        const allowed = [
            'Match not found',
            'Match cannot be cancelled',
            'You cannot cancel your own match',
            'A valid reason is required'
        ];

        return json({
            error: allowed.includes(message)
                ? message
                : 'Could not cancel match'
        }, allowed.includes(message) ? 409 : 502);
    }

    return json({
        success: true,
        status: result.data
    });
}
                if (path === '/api/admin/send-message') {

                    if (
                        !validMatchId(body.matchId) ||
                        typeof body.message !== 'string' ||
                        body.message.trim().length === 0 ||
                        body.message.trim().length > 500
                    ) {
                        return json({
                            error: 'Invalid message'
                        }, 400);
                    }

                    const result = await rpc(
                        'admin_send_match_message',
                        {
                            p_admin_id: user.id,
                            p_match_id: body.matchId,
                            p_message: body.message.trim()
                        },
                        env
                    );

                    if (!result.ok) {
                        if (result.data?.message === 'Admin access required') {
                            return json({
                                error: 'Admin access required'
                            }, 403);
                        }

                        return matchError(result);
                    }

                    return json({
                        success: true,
                        messageId: result.data
                    }, 201);
                }

                // OWNER STAFF MANAGEMENT

                if ([
                    '/api/admin/staff',
                    '/api/admin/find-player',
                    '/api/admin/set-admin'
                ].includes(path)) {

                    if (role !== 'owner') {
                        return json({
                            error: 'Owner access required'
                        }, 403);
                    }

                    let result;

                    if (path === '/api/admin/staff') {

                        result = await rpc(
                            'owner_list_staff',
                            { p_owner_id: user.id },
                            env
                        );

                    } else if (path === '/api/admin/find-player') {

                        const name = url.searchParams.get('name')?.trim();

                        if (!name || name.length > 100) {
                            return json({
                                error: 'Invalid player name'
                            }, 400);
                        }

                        result = await rpc(
                            'owner_search_player',
                            {
                                p_owner_id: user.id,
                                p_epic_name: name
                            },
                            env
                        );

                    } else {

                        if (
                            !validMatchId(body.userId) ||
                            typeof body.enabled !== 'boolean'
                        ) {
                            return json({
                                error: 'Invalid staff change'
                            }, 400);
                        }

                        result = await rpc(
                            'owner_set_admin',
                            {
                                p_owner_id: user.id,
                                p_target_id: body.userId,
                                p_enabled: body.enabled
                            },
                            env
                        );
                    }

                    if (!result.ok) {

                        const message = result.data?.message;

                        if (message === 'Owner access required') {
                            return json({ error: message }, 403);
                        }

                        const allowed = [
                            'Invalid player name',
                            'Invalid staff change',
                            'Cannot modify owner',
                            'Verified player required'
                        ];

                        return json({
                            error: allowed.includes(message)
                                ? message
                                : 'Could not manage staff'
                        }, allowed.includes(message) ? 409 : 502);
                    }

                    return json({
                        success: true,
                        data: result.data
                    });
                }

                // ADMIN MATCHES AND CHAT

                if (method === 'GET') {
                    const offset = Number(
                        url.searchParams.get('offset') ?? '0'
                    );

                    if (
                        !Number.isInteger(offset) ||
                        offset < 0 ||
                        offset > 10000
                    ) {
                        return json({ error: 'Invalid offset' }, 400);
                    }

                    if (path === '/api/admin/matches') {
                        const filter =
                            url.searchParams.get('filter') ?? 'review';

                        const result = await rpc(
                            'admin_list_matches',
                            {
                                p_admin_id: user.id,
                                p_filter: filter,
                                p_offset: offset
                            },
                            env
                        );

                        if (!result.ok) return adminError(result);

                        return json({
                            matches: result.data
                        });
                    }

                    const matchId = url.searchParams.get('matchId');

                    if (!validMatchId(matchId)) {
                        return json({ error: 'Invalid match ID' }, 400);
                    }

                    const result = await rpc(
                        'admin_list_match_messages_v2',
                        {
                            p_admin_id: user.id,
                            p_match_id: matchId,
                            p_offset: offset
                        },
                        env
                    );

                    if (!result.ok) return adminError(result);

                    return json({
                        messages: result.data
                    });
                }

                // ADMIN RESOLVE MATCH

                if (
                    !validMatchId(body.matchId) ||
                    ![1, 2].includes(body.winningTeam) ||
                    typeof body.reason !== 'string' ||
                    body.reason.trim().length === 0 ||
                    body.reason.trim().length > 500
                ) {
                    return json({
                        error: 'Invalid resolution'
                    }, 400);
                }

                const result = await rpc(
                    'admin_resolve_match',
                    {
                        p_admin_id: user.id,
                        p_match_id: body.matchId,
                        p_winning_team: body.winningTeam,
                        p_reason: body.reason.trim()
                    },
                    env
                );

                if (!result.ok) return adminError(result);

                return json({
                    success: true,
                    status: result.data
                });

            } catch {
                return json({
                    error: 'Admin request failed'
                }, 500);
            }
        }

        // MATCHMAKING API
if (path === '/api/matches/history') {

    if (request.method !== 'GET') {
        return json({
            error: 'Method not allowed'
        }, 405);
    }

    try {
        const user = await getUser(request);

        if (!user?.id) {
            return json({
                error: 'Sign in required'
            }, 401);
        }

        if (!env.SUPABASE_SECRET_KEY) {
            return json({
                error: 'Server configuration missing'
            }, 503);
        }

        const offset = Number(
            url.searchParams.get('offset') ?? '0'
        );

        if (
            !Number.isInteger(offset) ||
            offset < 0 ||
            offset > 10000
        ) {
            return json({
                error: 'Invalid offset'
            }, 400);
        }

        const result = await rpc(
            'get_my_match_history',
            {
                p_user_id: user.id,
                p_offset: offset
            },
            env
        );

        if (!result.ok) {
            return json({
                error: 'Could not load match history'
            }, 502);
        }

        return json({
            history: result.data
        });

    } catch {
        return json({
            error: 'Match history request failed'
        }, 500);
    }
}
        if (path.startsWith('/api/matches/')) {
            try {
                const action = path.slice('/api/matches/'.length);

                const getActions = [
                    'list',
                    'current',
                    'messages',
                    'active-state'
                ];

                const postActions = [
                    'create',
                    'cancel',
                    'join',
                    'ready',
                    'cancel-pending',
                    'report-result',
                    'vote-cancellation',
                    'send-message'
                ];

                if (
                    !getActions.includes(action) &&
                    !postActions.includes(action)
                ) {
                    return json({
                        error: 'Not found'
                    }, 404);
                }

                const expectedMethod = getActions.includes(action)
                    ? 'GET'
                    : 'POST';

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

                // LIST MATCHES

                if (action === 'list') {
                    const result = await rpc(
                        'list_open_matches',
                        { p_user_id: user.id },
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return json({
                        matches: result.data
                    });
                }

                // CURRENT MATCH

                if (action === 'current') {
                    const result = await rpc(
                        'get_my_current_match',
                        { p_user_id: user.id },
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return json({
                        match: result.data
                    });
                }

                // MESSAGES AND ACTIVE STATE

                if (
                    action === 'messages' ||
                    action === 'active-state'
                ) {
                    const matchId = url.searchParams.get('matchId');

                    if (!validMatchId(matchId)) {
                        return json({
                            error: 'Invalid match ID'
                        }, 400);
                    }

                    const functionName = action === 'messages'
                        ? 'list_match_messages_v2'
                        : 'get_match_active_state';

                    const result = await rpc(
                        functionName,
                        {
                            p_user_id: user.id,
                            p_match_id: matchId
                        },
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return action === 'messages'
                        ? json({ messages: result.data })
                        : json({ state: result.data });
                }

                const body = await request.json().catch(() => null);

                if (
                    !body ||
                    typeof body !== 'object' ||
                    Array.isArray(body)
                ) {
                    return json({
                        error: 'Invalid request'
                    }, 400);
                }

                // CREATE MATCH

                if (action === 'create') {
                    const formats = ['1V1'];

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

                    if (!result.ok) return matchError(result);

                    return json({
                        success: true,
                        matchId: result.data
                    }, 201);
                }

                const matchId = body.matchId;

                if (!validMatchId(matchId)) {
                    return json({
                        error: 'Invalid match ID'
                    }, 400);
                }

                const parameters = {
                    p_user_id: user.id,
                    p_match_id: matchId
                };

                // CANCEL LISTING

                if (action === 'cancel') {
                    const result = await rpc(
                        'cancel_match',
                        parameters,
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return json({ success: true });
                }

                // JOIN, READY, CANCEL PENDING

                if (
                    action === 'join' ||
                    action === 'ready' ||
                    action === 'cancel-pending'
                ) {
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

                    if (action === 'join') {
                        const verificationError =
                            await checkVerification(user, env);

                        if (verificationError) {
                            return verificationError;
                        }
                    }

                    const functions = {
                        join: 'join_match',
                        ready: 'ready_match',
                        'cancel-pending': 'cancel_pending_match'
                    };

                    const result = await rpc(
                        functions[action],
                        parameters,
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return json({
                        success: true,
                        status: result.data
                    });
                }

                // LEGACY RESULT ROUTE

                if (action === 'report-result') {
                    if (!['win', 'loss'].includes(body.result)) {
                        return json({
                            error: 'Invalid result'
                        }, 400);
                    }

                    const result = await rpc(
                        'report_match_result',
                        {
                            ...parameters,
                            p_result: body.result
                        },
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return json({
                        success: true,
                        status: result.data
                    });
                }

                // MUTUAL CANCELLATION

                if (action === 'vote-cancellation') {
                    if (typeof body.accepted !== 'boolean') {
                        return json({
                            error: 'Invalid cancellation vote'
                        }, 400);
                    }

                    const result = await rpc(
                        'vote_match_cancellation',
                        {
                            ...parameters,
                            p_accepted: body.accepted
                        },
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return json({
                        success: true,
                        status: result.data
                    });
                }

                // PLAYER CHAT

                if (action === 'send-message') {
                    if (
                        typeof body.message !== 'string' ||
                        body.message.trim().length === 0 ||
                        body.message.trim().length > 500
                    ) {
                        return json({
                            error: 'Invalid message'
                        }, 400);
                    }

                    const result = await rpc(
                        'send_match_message',
                        {
                            ...parameters,
                            p_message: body.message.trim()
                        },
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return json({
                        success: true,
                        messageId: result.data
                    }, 201);
                }

                return json({
                    error: 'Not found'
                }, 404);

            } catch {
                return json({
                    error: 'Matchmaking request failed'
                }, 500);
            }
        }

        return env.ASSETS.fetch(request);
    }
};
