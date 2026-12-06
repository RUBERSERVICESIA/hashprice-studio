/* ============================================================
   HashPrice Studio — Motor de cálculo
   Todas las fórmulas son verificables y usan el bloque base:
     1 TH/s = 1e12 H/s · 86400 s/día · 2^32 hashes por unidad de dificultad
   ============================================================ */
(function (root) {
  'use strict';

  var SEC_PER_DAY = 86400;
  var HASHES_PER_TH = 1e12;
  var TWO_POW_32 = 4294967296;
  var SUBSIDY = 3.125;          // BTC por bloque (época posterior al halving de 2024)

  /** Bloques/día que resuelve 1 TH/s con una dificultad dada. */
  function blocksPerDayPerTH(difficulty) {
    if (!difficulty || difficulty <= 0) return 0;
    return (SEC_PER_DAY * HASHES_PER_TH) / (difficulty * TWO_POW_32);
  }

  /** Ingreso en BTC de 1 TH/s en un día. */
  function btcPerThDay(difficulty, rewardPerBlock) {
    return blocksPerDayPerTH(difficulty) * (rewardPerBlock || SUBSIDY);
  }

  /** Hashprice implícito: USD por TH/s y día. */
  function hashpriceFromDifficulty(difficulty, rewardPerBlock, btcPrice) {
    return btcPerThDay(difficulty, rewardPerBlock) * (btcPrice || 0);
  }

  /** Equivalencias de potencia: TH/s totales -> W totales. */
  function wattsFor(th, jPerTh) {
    return th * jPerTh;
  }

  /** Consumo eléctrico diario en kWh. */
  function kwhPerDay(th, jPerTh) {
    return (wattsFor(th, jPerTh) * 24) / 1000;
  }

  function energyUsdPerDay(th, jPerTh, usdPerKwh) {
    return kwhPerDay(th, jPerTh) * (usdPerKwh || 0);
  }

  /**
   * Proyección financiera con dificultad y precio variables.
   * revBtcDay = ingreso bruto diario por TH (BTC) × TH
   */
  function project(o) {
    var revBtcDay = o.revBtcDay || 0;
    var price = o.btcPrice || 0;
    var energyDay = o.energyDay || 0;
    var otherDay = o.otherDay || 0;
    var fee = (o.poolFeePct || 0) / 100;
    var g = (o.diffGrowthPctMonth || 0) / 100;   // crecimiento mensual de dificultad
    var pg = (o.priceGrowthPctYear || 0) / 100;  // crecimiento anual del precio
    var days = Math.max(1, Math.round(o.days || 1));

    var grossUsd = 0, grossBtc = 0, energy = 0, other = 0;
    for (var d = 0; d < days; d++) {
      var df = g !== 0 ? Math.pow(1 + g, -d / 30) : 1;
      var pf = pg !== 0 ? Math.pow(1 + pg, d / 365) : 1;
      var btc = revBtcDay * df * (1 - fee);
      grossBtc += btc;
      grossUsd += btc * price * pf;
      energy += energyDay;
      other += otherDay;
    }
    var net = grossUsd - energy - other;
    return {
      days: days,
      grossUsd: grossUsd,
      grossBtc: grossBtc,
      energy: energy,
      other: other,
      net: net,
      netBtc: price > 0 ? net / price : 0,
      marginPct: grossUsd > 0 ? (net / grossUsd) * 100 : 0
    };
  }

  /** Tarifa eléctrica máxima (USD/kWh) para no perder dinero. */
  function breakEvenEnergy(th, jPerTh, revUsdDay, otherDay) {
    var kwh = kwhPerDay(th, jPerTh);
    if (kwh <= 0 || revUsdDay <= 0) return 0;
    return Math.max(0, (revUsdDay - (otherDay || 0)) / kwh);
  }

  /** Hashprice mínimo (USD/TH/día) para cubrir la operación. */
  function breakEvenHashprice(th, revUsdDayCubierto, energyDay, otherDay) {
    if (th <= 0) return 0;
    return (energyDay + (otherDay || 0)) / th;
  }

  function paybackDays(capexUsd, netDayUsd) {
    if (netDayUsd <= 0) return null;
    return capexUsd / netDayUsd;
  }

  root.Calc = {
    SUBSIDY: SUBSIDY,
    blocksPerDayPerTH: blocksPerDayPerTH,
    btcPerThDay: btcPerThDay,
    hashpriceFromDifficulty: hashpriceFromDifficulty,
    wattsFor: wattsFor,
    kwhPerDay: kwhPerDay,
    energyUsdPerDay: energyUsdPerDay,
    project: project,
    breakEvenEnergy: breakEvenEnergy,
    breakEvenHashprice: breakEvenHashprice,
    paybackDays: paybackDays
  };
})(typeof window !== 'undefined' ? window : globalThis);
