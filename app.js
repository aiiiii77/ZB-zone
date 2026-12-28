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

async function getDiscordIdentity() {
    const { data, error } =
        await db.auth.getUserIdentities();

    if (error) throw error;

    return data.identities.find(
        identity => identity.provider === 'discord'
    ) || null;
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

window.ZB = {
    signUp,
    signIn,
    signOut,
    getProfile,
    createProfile,
    connectDiscord,
    getDiscordIdentity
};
