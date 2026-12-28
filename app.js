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

async function createProfile(username) {
    const { data: { user }, error } = await db.auth.getUser();

    if (error || !user) {
        throw new Error('You must sign in first.');
    }

    const { error: profileError } = await db
        .from('profiles')
        .insert({
            id: user.id,
            username
        });

    if (profileError) throw profileError;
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
    const { data, error } =
        await db.auth.getUserIdentities();

    if (error) throw error;

    return data.identities.find(
        identity => identity.provider === 'discord'
    ) || null;
}

async function verifyEpic() {
    const { data: { session }, error } =
        await db.auth.getSession();

    if (error || !session) {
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
async function getSession() {
    const { data, error } = await db.auth.getSession();

    if (error) throw error;

    return data.session;
}

async function getVerification() {
    const { data, error } = await db.rpc(
        'get_my_verification'
    );

    if (error) throw error;

    return data?.[0] || null;
} async function initializeProfile() {
    const { error } = await db.rpc(
        'initialize_my_profile'
    );

    if (error) throw error;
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

    const result = await response.json();

    if (!response.ok) {
        throw new Error(
            result.error || 'Matchmaking request failed'
        );
    }

    return result;
}

async function createMatch(format, gameMode, title = '') {
    return await matchRequest('create', 'POST', {
        format,
        gameMode,
        title
    });
}

async function cancelMatch(matchId) {
    return await matchRequest('cancel', 'POST', {
        matchId
    });
}

async function listMatches() {
    const result = await matchRequest('list');
    return result.matches || [];
}
window.ZB = {
    signUp,
    signIn,
    signOut,
    getProfile,
    createProfile,
    connectDiscord,
    getDiscordIdentity,
    verifyEpic,
    getSession,
    getVerification,
    initializeProfile,
    createMatch,
    cancelMatch,
    listMatches
};
