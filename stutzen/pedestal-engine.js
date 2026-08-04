// Pedestal Engine — pure calculation, extracted verbatim from stutzen/script.js.
// No behavior change: same coefficients, same output shape. Classic script (no
// import/export); attaches to window so both stutzen/script.js and any external
// consumer (e.g. the Raised Floor System combination page) can call it directly.
(function (window) {
  function normalizeText(value) {
    return String(value ?? "")
      .normalize("NFKC")
      .replace(/\u00A0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function canonicalHeader(value) {
    return normalizeText(value).toLowerCase().replace(/\s+/g, "");
  }

  function field(record, key) {
    return record?.[canonicalHeader(key)] ?? "";
  }

  function toNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    const parsed = Number(String(value).replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }

  function calculate(record) {
    const weight = toNumber(field(record, "Wt of installation kit (kg)"));
    if (weight === null) return null;

    const x = weight - 0.18;

    const values = {
      "A1-A3": 2.37770482179021 * x + 0.128719095432339,
      "A4": 0.00981137514570162 * x + 0.00178844305645018,
      "A5": 0.0738221792872456 * x,
      "C1": 0,
      "C2": 0.00441947648597122 * x + 0.000805593702931929,
      "C3": 0.168928508185918,
      "C4": 0.000768418074781768 * x,
      "D": -1.56466494946565 * x
    };

    values["A1-C4"] =
      values["A1-A3"] +
      values["A4"] +
      values["A5"] +
      values["C1"] +
      values["C2"] +
      values["C3"] +
      values["C4"];

    return values;
  }

  window.PedestalEngine = { calculate, toNumber, field, canonicalHeader };
})(window);
