const MM_TO_ML = [
    0, 16, 43, 70, 97, 124, 151, 179, 206, 233,
    261, 288, 316, 343, 371, 398, 426, 453, 481, 509,
    537, 564, 592, 620, 648, 676, 704, 732, 760, 788,
    816, 844, 872, 900, 929, 957, 985, 1013, 1042, 1070,
    1104, 1138, 1172, 1207, 1242, 1277, 1312, 1347, 1382, 1417,
    1453, 1488, 1523, 1559, 1594, 1630, 1665, 1701, 1736, 1772,
    1808, 1843, 1879, 1915, 1951, 1986, 2022, 2058
];
const TANK_MAX_ML = MM_TO_ML[MM_TO_ML.length - 1];

export function tankReading(currentLevel, refillLevel, unit) {
    if (!Number.isFinite(currentLevel) || currentLevel < 0) {
        return { text: '--', fraction: 0, low: false };
    }
    const mm = Math.round(currentLevel);
    const ml = MM_TO_ML[mm] ?? TANK_MAX_ML;
    return {
        text: unit === 'ml' ? ml + 'ml' : mm + 'mm',
        fraction: ml / TANK_MAX_ML,
        low: Number.isFinite(refillLevel) && refillLevel > 0 && currentLevel <= refillLevel
    };
}
