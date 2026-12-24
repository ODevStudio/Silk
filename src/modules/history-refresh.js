function matches(id, { knownId, expectedId }) {
    if (typeof id !== 'string' || !id) return false;
    return expectedId ? id === expectedId : id !== knownId;
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export function createNewestShotRefresh({ getLatestShotSummary, reload, showNewest, isLive, wait = delay }) {
    let current = null;
    let inFlight = null;

    async function refresh(target) {
        const { tries, intervalMs, latest } = target;
        for (let attempt = 0; attempt < tries; attempt++) {
            if (attempt > 0) await wait(intervalMs);
            if (target !== current) return;
            if (attempt > 0 && isLive()) continue;

            const last = attempt === tries - 1;
            if (!last) {
                const summary = attempt === 0 && latest
                    ? latest
                    : await getLatestShotSummary(intervalMs).catch(() => null);
                if (target !== current) return;
                if (!matches(summary?.id, target)) continue;
            }

            if (isLive()) continue;
            const newestId = await reload();
            if (target !== current) return;
            if (last || matches(newestId, target)) {
                if (!isLive()) await showNewest();
                return;
            }
        }
    }

    async function run() {
        try {
            while (current) {
                const target = current;
                await refresh(target);
                if (current === target) current = null;
            }
        } finally {
            current = null;
            inFlight = null;
        }
    }

    return function refreshToNewestShot(knownId, { latest, expectedId = latest?.id, tries = 6, intervalMs = 2000 } = {}) {
        if (expectedId && current?.expectedId === expectedId) return inFlight;
        if (current && current.knownId === knownId && (latest || !expectedId)) return inFlight;
        current = { knownId, latest, expectedId, tries, intervalMs };
        inFlight ??= run();
        return inFlight;
    };
}
