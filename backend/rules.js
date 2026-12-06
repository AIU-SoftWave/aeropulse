const DUST_THRESHOLD = Number(process.env.DUST_THRESHOLD || 500);
const TEMP_THRESHOLD = Number(process.env.TEMP_THRESHOLD || 30);
const thresholds = { dust: DUST_THRESHOLD, temp: TEMP_THRESHOLD };

function evaluateRules({ dust, temp } = {}, manualOverride) {
  if (manualOverride?.active) {
    const command = manualOverride.command;
    const on = command === 'ON';
    return { command, relay: on, buzzer: on, led: on ? 'RED' : 'GREEN', alert: on, reason: 'manual_override' };
  }
  const highDust = Number(dust) > DUST_THRESHOLD;
  const highTemp = Number(temp) > TEMP_THRESHOLD;
  if (highDust || highTemp) {
    return { command: 'ON', relay: true, buzzer: true, led: 'RED', alert: true, reason: highDust ? 'high_dust' : 'high_temp' };
  }
  return { command: 'OFF', relay: false, buzzer: false, led: 'GREEN', alert: false, reason: 'air_clear' };
}

module.exports = { thresholds, evaluateRules };
