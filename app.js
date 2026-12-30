import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const db = createClient(
    'https://frwgltlumtjfcxprlicq.supabase.co',
    'sb_publishable_eQTEQhxb0bukPDzERIsqJg_LisOwHN7'
);

async function signUp(email, password) {
    const { error } = await db.auth.signUp({
        email,
        password,
        options: {
            emailRedirectTo: window.location.origin + '/'
        }
    });

    if (error) throw error;
}

async function signIn(email, password) {
    const { error } = await db.auth.signInWithPassword({
        email,
        password
    });

    if (error) throw error;
}

async function signOut() {
    const { error } = await db.auth.signOut();

    if (error) throw error;
}

async function getSession() {
    const { data, error } = await db.auth.getSession();

    if (error) throw error;

    return data.session;
}

async function getProfile() {
    const { data: { user }, error } = await db.auth.getUser();

    if (error || !user) return null;

    const { data, error: profileError } = await db
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();

    if (profileError) throw profileError;

    return data;
}

async function initializeProfile() {
    const { error } = await db.rpc('initialize_my_profile');

    if (error) throw error;
}

async function connectDiscord() {
    const { data: { user }, error: userError } =
        await db.auth.getUser();

    if (userError || !user) {
        throw new Error('You must sign in first.');
    }

    const { error } = await db.auth.linkIdentity({
        provider: 'discord',
        options: {
            redirectTo: window.location.origin + '/'
        }
    });

    if (error) throw error;
}

async function getDiscordIdentity() {
    const { data, error } = await db.auth.getUserIdentities();

    if (error) throw error;

    return data.identities.find(
        identity => identity.provider === 'discord'
    ) || null;
}

async function verifyEpic() {
    const session = await getSession();

    if (!session) {
        throw new Error('You must sign in first.');
    }

    const response = await fetch('/api/verify-epic', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json'
        },
        cache: 'no-store'
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(
            result.yuniteStatus
                ? `Yunite error: ${result.yuniteStatus}`
                : result.error || 'Verification failed'
        );
    }

    return result;
}

async function getVerification() {
    const { data, error } = await db.rpc('get_my_verification');

    if (error) throw error;

    return data?.[0] || null;
}

async function matchRequest(path, method = 'GET', body) {
    const session = await getSession();

    if (!session) {
        throw new Error('You must sign in first.');
    }

    const response = await fetch('/api/matches/' + path, {
        method,
        headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json'
        },
        body: body === undefined
            ? undefined
            : JSON.stringify(body),
        cache: 'no-store'
    });

    const result = await response.json().catch(() => null);

    if (!response.ok || !result) {
        throw new Error(
            result?.error || 'Matchmaking request failed'
        );
    }

    return result;
}


// CREATE MATCH

async function createMatch(format, gameMode, title = '') {
    return await matchRequest('create', 'POST', {
        format,
        gameMode,
        title
    });
}


// CANCEL PUBLISHED MATCH

async function cancelMatch(matchId) {
    return await matchRequest('cancel', 'POST', {
        matchId
    });
}


// LIST AVAILABLE MATCHES

async function listMatches() {
    const result = await matchRequest('list');

    return result.matches || [];
}


// JOIN MATCH

async function joinMatch(matchId) {
    return await matchRequest('join', 'POST', {
        matchId
    });
}


// READY

async function readyMatch(matchId) {
    return await matchRequest('ready', 'POST', {
        matchId
    });
}


// CANCEL PENDING MATCH

async function cancelPendingMatch(matchId) {
    return await matchRequest('cancel-pending', 'POST', {
        matchId
    });
}


// CURRENT MATCH

async function getCurrentMatch() {
    const result = await matchRequest('current');

    return result.match || null;
}


// REPORT WIN OR LOSS

async function reportResult(matchId, result) {
    return await matchRequest('report-result', 'POST', {
        matchId,
        result
    });
}


// REQUEST, ACCEPT OR DECLINE CANCELLATION

async function voteCancellation(matchId, accepted) {
    return await matchRequest('vote-cancellation', 'POST', {
        matchId,
        accepted
    });
}


// SEND CHAT MESSAGE

async function sendMatchMessage(matchId, message) {
    return await matchRequest('send-message', 'POST', {
        matchId,
        message
    });
}


// GET CHAT MESSAGES

async function getMatchMessages(matchId) {
    const result = await matchRequest(
        'messages?matchId=' + encodeURIComponent(matchId)
    );

    return result.messages || [];
}


// GET ACTIVE MATCH STATE

async function getActiveMatchState(matchId) {
    const result = await matchRequest(
        'active-state?matchId=' + encodeURIComponent(matchId)
    );

    return result.state || null;
}


// EXPORT ALL FUNCTIONS

window.ZB = {
    signUp,
    signIn,
    signOut,
    getSession,
    getProfile,
    initializeProfile,
    connectDiscord,
    getDiscordIdentity,
    verifyEpic,
    getVerification,
    createMatch,
    cancelMatch,
    listMatches,
    joinMatch,
    readyMatch,
    cancelPendingMatch,
    getCurrentMatch,
    reportResult,
    voteCancellation,
    sendMatchMessage,
    getMatchMessages,
    getActiveMatchState
};
async function adminRequest(path, method = 'GET', body) {
    const session = await getSession();

    if (!session) {
        throw new Error('You must sign in first.');
    }

    const response = await fetch('/api/admin/' + path, {
        method,
        headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json'
        },
        body: body === undefined
            ? undefined
            : JSON.stringify(body),
        cache: 'no-store'
    });

    const result = await response.json().catch(() => null);

    if (!response.ok || !result) {
        throw new Error(
            result?.error || 'Admin request failed'
        );
    }

    return result;
}

async function getStaffRole() {
    const result = await adminRequest('role');

    return result.role || null;
}

async function requestReview(matchId) {
    return await matchRequest('request-review', 'POST', {
        matchId
    });
}

async function adminListMatches(filter = 'review', offset = 0) {
    const result = await adminRequest(
        'matches?filter=' + encodeURIComponent(filter) +
        '&offset=' + encodeURIComponent(offset)
    );

    return result.matches || [];
}

async function adminGetMatchMessages(matchId, offset = 0) {
    const result = await adminRequest(
        'messages?matchId=' + encodeURIComponent(matchId) +
        '&offset=' + encodeURIComponent(offset)
    );

    return result.messages || [];
}

async function adminResolveMatch(matchId, winningTeam, reason) {
    return await adminRequest('resolve', 'POST', {
        matchId,
        winningTeam,
        reason
    });
}

Object.assign(window.ZB, {
    getStaffRole,
    requestReview,
    adminListMatches,
    adminGetMatchMessages,
    adminResolveMatch
});
async function adminSendMatchMessage(matchId, message) {
    return await adminRequest('send-message', 'POST', {
        matchId,
        message
    });
}

window.ZB.adminSendMatchMessage = adminSendMatchMessage;
async function ownerListStaff() {
    const result = await adminRequest('staff');

    return result.data || [];
}

async function ownerFindPlayer(epicName) {
    const result = await adminRequest(
        'find-player?name=' + encodeURIComponent(epicName)
    );

    return result.data || [];
}

async function ownerSetAdmin(userId, enabled) {
    const result = await adminRequest('set-admin', 'POST', {
        userId,
        enabled
    });

    return result.data;
}

Object.assign(window.ZB, {
    ownerListStaff,
    ownerFindPlayer,
    ownerSetAdmin
});
async function adminCancelMatch(matchId, reason) {
    return await adminRequest('cancel', 'POST', {
        matchId,
        reason
    });
}

window.ZB.adminCancelMatch = adminCancelMatch;
async function getMatchHistory(offset = 0) {

    const result = await matchRequest(
        'history?offset=' + encodeURIComponent(offset)
    );

    return result.history || [];
}

window.ZB.getMatchHistory = getMatchHistory;
async function ownerListBans() {

    const result = await adminRequest('bans');

    return result.data || [];
}

async function ownerBanPlayer(userId, reason) {

    const result = await adminRequest('ban-player', 'POST', {
        userId,
        reason
    });

    return result.data;
}

async function ownerUnbanPlayer(banId, reason) {

    const result = await adminRequest('unban-player', 'POST', {
        banId,
        reason
    });

    return result.data;
}

Object.assign(window.ZB, {
    ownerListBans,
    ownerBanPlayer,
    ownerUnbanPlayer
});
window.ZB.signInWithDiscord = async function () {
    const { error } = await db.auth.signInWithOAuth({
        provider: 'discord',
        options: {
            redirectTo: window.location.origin + '/'
        }
    });

    if (error) throw error;
};
// ZB ZONE - MATCH NOTIFICATION SOUND

{
    let audioContext = null;
    let initialized = false;
    const notifiedMatches = new Set();

    async function unlockAudio() {
        try {
            const AudioContextClass =
                window.AudioContext || window.webkitAudioContext;

            if (!AudioContextClass) return;

            if (!audioContext) {
                audioContext = new AudioContextClass();
            }

            await audioContext.resume();
        } catch {
            // Audio is unavailable.
        }
    }

    document.addEventListener('pointerdown', unlockAudio);
    document.addEventListener('keydown', unlockAudio);

    function playMatchSound() {
        if (!audioContext || audioContext.state !== 'running') return;

        try {
            const now = audioContext.currentTime;

            [660, 880].forEach((frequency, index) => {
                const oscillator = audioContext.createOscillator();
                const gain = audioContext.createGain();
                const start = now + index * 0.16;

                oscillator.type = 'sine';
                oscillator.frequency.value = frequency;

                gain.gain.setValueAtTime(0.001, start);
                gain.gain.exponentialRampToValueAtTime(
                    0.08, start + 0.025
                );
                gain.gain.exponentialRampToValueAtTime(
                    0.001, start + 0.15
                );

                oscillator.connect(gain);
                gain.connect(audioContext.destination);

                oscillator.start(start);
                oscillator.stop(start + 0.16);
            });
        } catch {
            // Sound must not interrupt matchmaking.
        }
    }

    const originalGetCurrentMatch = window.ZB.getCurrentMatch;

    window.ZB.getCurrentMatch = async function (...args) {
        const match = await originalGetCurrentMatch(...args);

        const isHost = match?.players?.some(player =>
            player.is_me && Number(player.team) === 1
        );

        if (match?.status === 'pending' && isHost) {
            const notificationId =
                match.id + ':' + match.ready_deadline;

            if (!notifiedMatches.has(notificationId)) {
                notifiedMatches.add(notificationId);

                if (initialized) {
                    playMatchSound();
                }
            }
        }

        initialized = true;

        return match;
    };
}
// ZB ZONE - TOURNAMENT SYSTEM

window.ZB.listTournaments = async function (includePast = false) {

    const { data, error } = await db.rpc(
        'list_zb_tournaments',
        {
            p_include_past: includePast
        }
    );

    if (error) throw error;

    return data || [];
};

window.ZB.manageTournament = async function (
    action,
    {
        id = null,
        title = null,
        startsUk = null,
        prizes = ''
    } = {}
) {

    const { data, error } = await db.rpc(
        'manage_zb_tournament',
        {
            p_action: action,
            p_id: id,
            p_title: title,
            p_starts_uk: startsUk,
            p_prizes: prizes
        }
    );

    if (error) throw error;

    return data;
};
