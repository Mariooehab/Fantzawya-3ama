// Pure helpers for "one active device per account".
export const DEVICE_ID_KEY = "fantzawyaDeviceId";
let memoryDeviceId = null;

function randomId() {
    const bytes = new Uint8Array(16);
    if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

// Tabs of the same browser share one id, so they never kick each other.
export function getOrCreateDeviceId(storage) {
    try {
        const store = storage ?? globalThis.localStorage;
        const saved = store?.getItem(DEVICE_ID_KEY);
        if (saved && /^[a-z0-9]{8,64}$/i.test(saved)) return saved;
        const fresh = randomId();
        store?.setItem(DEVICE_ID_KEY, fresh);
        return fresh;
    } catch {
        memoryDeviceId = memoryDeviceId || randomId();
        return memoryDeviceId;
    }
}

export function describeDevice(userAgent = "", isNativeApp = false) {
    if (isNativeApp) return "Android app";
    const ua = String(userAgent);
    const browser = /Edg\//.test(ua) ? "Edge"
        : /OPR\/|Opera/.test(ua) ? "Opera"
        : /Firefox\//.test(ua) ? "Firefox"
        : /Chrome\/|CriOS/.test(ua) ? "Chrome"
        : /Safari\//.test(ua) ? "Safari" : "Browser";
    const os = /Android/.test(ua) ? "Android"
        : /iPhone|iPad|iPod/.test(ua) ? "iOS"
        : /Windows/.test(ua) ? "Windows"
        : /Mac OS X|Macintosh/.test(ua) ? "Mac"
        : /Linux/.test(ua) ? "Linux" : "";
    return (os ? browser + " on " + os : browser).slice(0, 80);
}

export function buildClaimDoc(deviceId, deviceLabel, serverTimestamp) {
    return { deviceId, deviceLabel: String(deviceLabel).slice(0, 80), claimedAt: serverTimestamp };
}

// "claim" = no doc yet, "kick" = another device owns the account, "keep" = we own it.
export function sessionVerdict(data, deviceId) {
    if (!data || typeof data.deviceId !== "string") return "claim";
    return data.deviceId === deviceId ? "keep" : "kick";
}
