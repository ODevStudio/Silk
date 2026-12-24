function emptyRange() {
    return { maxPressure: -Infinity, maxFlow: -Infinity, minTemp: Infinity, maxTemp: -Infinity };
}

export function createShotSamples() {
    return {
        timestamps: [],
        pressures: [],
        flows: [],
        weights: [],
        temperatures: [],
        substates: [],
        volumes: [],
        preinfusionEndIndex: -1,
        finalWeight: null,
        pi: emptyRange(),
        ex: emptyRange(),
    };
}

export function appendShotSample(shot, machine, weight) {
    const substate = machine?.state?.substate;
    if (substate !== 'preinfusion' && substate !== 'pouring') return false;

    const index = shot.timestamps.length;
    const timestamp = new Date(machine.timestamp).getTime();
    const { pressure, flow, groupTemperature } = machine;
    let volume = 0;
    if (index > 0) {
        const seconds = (timestamp - shot.timestamps[index - 1]) / 1000;
        volume = (shot.volumes[index - 1] || 0) + shot.flows[index - 1] * seconds;
        if (substate === 'pouring' && shot.preinfusionEndIndex === -1) {
            shot.preinfusionEndIndex = index - 1;
        }
    }

    shot.timestamps.push(timestamp);
    shot.pressures.push(pressure);
    shot.flows.push(flow);
    shot.weights.push(weight ?? null);
    shot.temperatures.push(groupTemperature);
    shot.substates.push(substate);
    shot.volumes.push(volume);

    const phase = shot.preinfusionEndIndex === -1 ? shot.pi : shot.ex;
    phase.maxPressure = Math.max(phase.maxPressure, pressure);
    phase.maxFlow = Math.max(phase.maxFlow, flow);
    phase.minTemp = Math.min(phase.minTemp, groupTemperature);
    phase.maxTemp = Math.max(phase.maxTemp, groupTemperature);
    return true;
}
