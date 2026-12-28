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

    const response = await fetch(SUPABASE_URL + '/auth/v1/user', {
        headers: {
            apikey: SUPABASE_KEY,
            Authorization: authorization
        }
    });

    return response.ok ? await response.json() : null;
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
        return { error: true, status: response.status };
    }

    const data = await response.json();

    return {
        player: data.users?.find(
            entry => entry.discord?.id === discordId
        )
    };
}

async function rpc(name, parameters, env) {
    const response = await fetch(
        SUPABASE_URL + '/rest/v1/rpc/' + name,
        {
            method: 'POST',
            headers: {
                apikey: env.SUPABASE_SECRET_KEY,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(parameters)
        }
    );

    return {
        ok: response.ok,
        data: await response.json().catch(() => null)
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

    const saved = (await response.json())[0];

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

function validText(value) {
    return typeof value === 'string' &&
        value.trim().length > 0 &&
        value.trim().length <= 500;
}

function validOffset(value) {
    return Number.isInteger(value) &&
        value >= 0 &&
        value <= 10000;
}

function matchError(result) {
    const allowed = [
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
        error: allowed.includes(message)
            ? message
            : 'Could not process match request'
    }, allowed.includes(message) ? 409 : 502);
}

function staffError(result) {
    const message = result.data?.message;

    if ([
        'Admin access required',
        'Owner access required'
    ].includes(message)) {
        return json({ error: message }, 403);
    }

    const allowed = [
        'Match not found',
        'Chat unavailable',
        'Match cannot be resolved',
        'Match cannot be cancelled',
        'You cannot resolve your own match',
        'You cannot cancel your own match',
        'Invalid winning team',
        'A valid reason is required',
        'Invalid player count',
        'Missing player profiles',
        'Unsupported match format',
        'Invalid filter',
        'Invalid offset',
        'Invalid player name',
        'Invalid staff change',
        'Cannot modify owner',
        'Verified player required',
        'Invalid player',
        'Remove staff permissions first',
        'Active ban not found'
    ];

    return json({
        error: allowed.includes(message)
            ? message
            : 'Admin request failed'
    }, allowed.includes(message) ? 409 : 502);
}

async function verifyEpic(user, env) {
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

    const result = await getEpicPlayer(discordId, env);

    if (result.error) {
        return json({
            error: 'Yunite request failed',
            yuniteStatus: result.status
        }, 502);
    }

    const player = result.player;

    if (!player?.epic?.epicID || !player?.epic?.epicName) {
        return json({
            verified: false,
            message: 'Epic Games account not linked'
        });
    }

    const response = await fetch(
        SUPABASE_URL + '/rest/v1/epic_verifications?on_conflict=user_id',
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

    if (!response.ok) {
        const error = await response.json().catch(() => ({}));

        if (error.code === '23505') {
            return json({
                verified: false,
                message: 'This Epic or Discord account is already registered.'
            }, 409);
        }

        return json({
            error: 'Could not save verification'
        }, 502);
    }

    const ban = await rpc(
        'get_account_ban',
        { p_user_id: user.id },
        env
    );

    if (!ban.ok || typeof ban.data?.banned !== 'boolean') {
        return json({
            error: 'Could not check account status'
        }, 503);
    }

    if (ban.data.banned) {
        return json({
            error: 'Account banned: ' +
                (ban.data.reason || 'Contact an administrator')
        }, 403);
    }

    return json({
        verified: true,
        epicName: player.epic.epicName
    });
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

        if (!path.startsWith('/api/')) {
            return env.ASSETS.fetch(request);
        }

        try {

            const user = await fetchUser(request);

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

            // ACCOUNT BAN CHECK

            const ban = await rpc(
                'get_account_ban',
                { p_user_id: user.id },
                env
            );

            if (
                !ban.ok ||
                typeof ban.data?.banned !== 'boolean'
            ) {
                return json({
                    error: 'Could not check account status'
                }, 503);
            }

            if (ban.data.banned) {
                return json({
                    error: 'Account banned: ' +
                        (ban.data.reason || 'Contact an administrator')
                }, 403);
            }

            // EPIC VERIFICATION

            if (path === '/api/verify-epic') {

                if (request.method !== 'POST') {
                    return json({
                        error: 'Method not allowed'
                    }, 405);
                }

                return await verifyEpic(user, env);
            }

            if (path === '/api/matches/report-result') {
                return json({
                    error: 'Only administrators can resolve matches'
                }, 403);
            }

            // ADMINISTRATION API

            if (path.startsWith('/api/admin/')) {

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
                    '/api/admin/bans': 'GET',
                    '/api/admin/ban-player': 'POST',
                    '/api/admin/unban-player': 'POST'
                };

                const method = routes[path];

                if (!method) {
                    return json({ error: 'Not found' }, 404);
                }

                if (request.method !== method) {
                    return json({
                        error: 'Method not allowed'
                    }, 405);
                }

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
                    return json({
                        error: 'Admin access required'
                    }, 403);
                }

                const body = method === 'POST'
                    ? await request.json().catch(() => null)
                    : null;

                if (
                    method === 'POST' &&
                    (
                        !body ||
                        typeof body !== 'object' ||
                        Array.isArray(body)
                    )
                ) {
                    return json({
                        error: 'Invalid request'
                    }, 400);
                }

                // OWNER ONLY: STAFF AND BANS

                const ownerRoutes = [
                    '/api/admin/staff',
                    '/api/admin/find-player',
                    '/api/admin/set-admin',
                    '/api/admin/bans',
                    '/api/admin/ban-player',
                    '/api/admin/unban-player'
                ];

                if (ownerRoutes.includes(path)) {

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

                        const name =
                            url.searchParams.get('name')?.trim();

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

                    } else if (path === '/api/admin/set-admin') {

                        if (
                            !validMatchId(body.userId) ||
                            typeof body.enabled !== 'boolean'
                        ) {
                            return json({
                                error: 'Invalid staff change'
                            }, 400);
                        }

                        if (body.enabled) {

                            const targetBan = await rpc(
                                'get_account_ban',
                                { p_user_id: body.userId },
                                env
                            );

                            if (
                                !targetBan.ok ||
                                typeof targetBan.data?.banned !== 'boolean'
                            ) {
                                return json({
                                    error: 'Could not check account status'
                                }, 503);
                            }

                            if (targetBan.data.banned) {
                                return json({
                                    error: 'Cannot promote a banned player'
                                }, 409);
                            }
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

                    } else if (path === '/api/admin/bans') {

                        result = await rpc(
                            'owner_list_bans',
                            { p_owner_id: user.id },
                            env
                        );

                    } else if (path === '/api/admin/ban-player') {

                        if (
                            !validMatchId(body.userId) ||
                            !validText(body.reason)
                        ) {
                            return json({
                                error: 'Invalid ban details'
                            }, 400);
                        }

                        result = await rpc(
                            'owner_ban_player',
                            {
                                p_owner_id: user.id,
                                p_target_id: body.userId,
                                p_reason: body.reason.trim()
                            },
                            env
                        );

                    } else {

                        if (
                            !validMatchId(body.banId) ||
                            !validText(body.reason)
                        ) {
                            return json({
                                error: 'Invalid ban details'
                            }, 400);
                        }

                        result = await rpc(
                            'owner_unban_player',
                            {
                                p_owner_id: user.id,
                                p_ban_id: body.banId,
                                p_reason: body.reason.trim()
                            },
                            env
                        );
                    }

                    if (!result.ok) return staffError(result);

                    return json({
                        success: true,
                        data: result.data
                    });
                }

                // ADMIN MATCH LIST AND CHAT

                if (method === 'GET') {

                    const offset = Number(
                        url.searchParams.get('offset') ?? '0'
                    );

                    if (!validOffset(offset)) {
                        return json({
                            error: 'Invalid offset'
                        }, 400);
                    }

                    if (path === '/api/admin/matches') {

                        const result = await rpc(
                            'admin_list_matches',
                            {
                                p_admin_id: user.id,
                                p_filter:
                                    url.searchParams.get('filter') ?? 'review',
                                p_offset: offset
                            },
                            env
                        );

                        if (!result.ok) return staffError(result);

                        return json({
                            matches: result.data
                        });
                    }

                    const matchId =
                        url.searchParams.get('matchId');

                    if (!validMatchId(matchId)) {
                        return json({
                            error: 'Invalid match ID'
                        }, 400);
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

                    if (!result.ok) return staffError(result);

                    return json({
                        messages: result.data
                    });
                }

                const matchId = body.matchId;

                if (!validMatchId(matchId)) {
                    return json({
                        error: 'Invalid match ID'
                    }, 400);
                }

                const parameters = {
                    p_admin_id: user.id,
                    p_match_id: matchId
                };

                // STAFF CHAT MESSAGE

                if (path === '/api/admin/send-message') {

                    if (!validText(body.message)) {
                        return json({
                            error: 'Invalid message'
                        }, 400);
                    }

                    const result = await rpc(
                        'admin_send_match_message',
                        {
                            ...parameters,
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

                if (!validText(body.reason)) {
                    return json({
                        error: 'A valid reason is required'
                    }, 400);
                }

                // ADMIN CANCELLATION

                if (path === '/api/admin/cancel') {

                    const result = await rpc(
                        'admin_cancel_match',
                        {
                            ...parameters,
                            p_reason: body.reason.trim()
                        },
                        env
                    );

                    if (!result.ok) return staffError(result);

                    return json({
                        success: true,
                        status: result.data
                    });
                }

                // ADMIN RESOLUTION

                if (![1, 2].includes(body.winningTeam)) {
                    return json({
                        error: 'Invalid winning team'
                    }, 400);
                }

                const result = await rpc(
                    'admin_resolve_match',
                    {
                        ...parameters,
                        p_winning_team: body.winningTeam,
                        p_reason: body.reason.trim()
                    },
                    env
                );

                if (!result.ok) return staffError(result);

                return json({
                    success: true,
                    status: result.data
                });
            }

            // MATCHMAKING API

            if (path.startsWith('/api/matches/')) {

                const action = path.slice('/api/matches/'.length);

                const getActions = [
                    'list',
                    'current',
                    'messages',
                    'active-state',
                    'history'
                ];

                const postActions = [
                    'create',
                    'cancel',
                    'join',
                    'ready',
                    'cancel-pending',
                    'vote-cancellation',
                    'send-message',
                    'request-review'
                ];

                if (
                    !getActions.includes(action) &&
                    !postActions.includes(action)
                ) {
                    return json({
                        error: 'Not found'
                    }, 404);
                }

                const method = getActions.includes(action)
                    ? 'GET'
                    : 'POST';

                if (request.method !== method) {
                    return json({
                        error: 'Method not allowed'
                    }, 405);
                }

                // LIST AND CURRENT MATCH

                if (action === 'list' || action === 'current') {

                    const result = await rpc(
                        action === 'list'
                            ? 'list_open_matches'
                            : 'get_my_current_match',
                        { p_user_id: user.id },
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return action === 'list'
                        ? json({ matches: result.data })
                        : json({ match: result.data });
                }

                // MATCH HISTORY

                if (action === 'history') {

                    const offset = Number(
                        url.searchParams.get('offset') ?? '0'
                    );

                    if (!validOffset(offset)) {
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
                }

                // PLAYER CHAT AND ACTIVE STATE

                if (
                    action === 'messages' ||
                    action === 'active-state'
                ) {

                    const matchId =
                        url.searchParams.get('matchId');

                    if (!validMatchId(matchId)) {
                        return json({
                            error: 'Invalid match ID'
                        }, 400);
                    }

                    const result = await rpc(
                        action === 'messages'
                            ? 'list_match_messages_v2'
                            : 'get_match_active_state',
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

                const body = await request.json()
                    .catch(() => null);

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

                if (!validMatchId(body.matchId)) {
                    return json({
                        error: 'Invalid match ID'
                    }, 400);
                }

                const parameters = {
                    p_user_id: user.id,
                    p_match_id: body.matchId
                };

                // CANCEL LISTING

                if (action === 'cancel') {

                    const result = await rpc(
                        'cancel_match',
                        parameters,
                        env
                    );

                    if (!result.ok) return matchError(result);

                    return json({
                        success: true
                    });
                }

                // JOIN, READY, CANCEL PENDING

                if ([
                    'join',
                    'ready',
                    'cancel-pending'
                ].includes(action)) {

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

                // REQUEST REVIEW

                if (action === 'request-review') {

                    const result = await rpc(
                        'request_match_review',
                        parameters,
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

                    if (!validText(body.message)) {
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
            }

            return json({
                error: 'Not found'
            }, 404);

        } catch {

            return json({
                error: 'API request failed'
            }, 500);
        }
    }
};
