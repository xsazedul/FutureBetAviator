/**
 * Provably Fair SHA-256 Engine & Realistic Simulated Player Pool.
 */
(function (global) {
  const AVATAR_PALETTE = [
    '#991b1b', '#b45309', '#1d4ed8', '#6d28d9',
    '#047857', '#be185d', '#374151', '#0f766e'
  ];

  const BOT_NAMES = [
    'H****7', 'G****n', 'B****n', 'A****s', 'F****2',
    'J****1', 'J****2', 'D****8', 'L****8', 'K****4',
    'M****r', 'R****9', 'S****a', 'T****3', 'V****k',
    'N****5', 'P****z', 'W****6', 'C****0', 'E****e',
    'Z****x', 'O****m', 'U****y', 'Y****2', 'Q****7'
  ];

  const STAKE_WEIGHTS = [
    1, 2, 4, 5, 6, 10, 15, 20, 25, 40, 50, 60, 100, 100, 100, 150, 200, 500
  ];

  function randomHex(bytes = 16) {
    const arr = new Uint8Array(bytes);
    if (global.crypto && global.crypto.getRandomValues) {
      global.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function randomSeedText(len = 16) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < len; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  /**
   * Pure JS SHA-256 fallback so Provably Fair works even on file:// origins
   * where window.crypto.subtle may be restricted.
   */
  function sha256Fallback(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;
    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};

    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }

    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;

    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const a = hash[0];
        const e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }

    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  async function sha256Hex(message) {
    if (global.crypto && global.crypto.subtle && global.TextEncoder) {
      try {
        const data = new TextEncoder().encode(message);
        const digest = await global.crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(digest), (b) =>
          b.toString(16).padStart(2, '0')
        ).join('');
      } catch (_) {
        // Fallback below
      }
    }
    return sha256Fallback(message);
  }

  /**
   * Computes authentic crash multiplier (~97% RTP) from a 64-char SHA-256 hex digest.
   */
  function multiplierFromHash(hexHash) {
    const first13 = hexHash.slice(0, 13);
    const h = parseInt(first13, 16);
    if (h % 33 === 0) return 1.0; // ~3% instant crash edge
    const e = Math.pow(2, 52);
    const raw = Math.floor((100 * e - h) / (e - h)) / 100;
    return Math.min(Math.max(1.0, raw), 1000.0);
  }

  async function computeRoundOutcome(serverSeed, combinedClientSeed) {
    const combined = `${serverSeed}:${combinedClientSeed}`;
    const hash = await sha256Hex(combined);
    const multiplier = multiplierFromHash(hash);
    return { combined, hash, multiplier };
  }

  function generateBotBets(count = 21) {
    const bets = [];
    for (let i = 0; i < count; i++) {
      const name = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
      const stake = STAKE_WEIGHTS[Math.floor(Math.random() * STAKE_WEIGHTS.length)];
      const color = AVATAR_PALETTE[i % AVATAR_PALETTE.length];

      // Realistic target cashout distribution: some conservative (1.2x-2.5x), some greedy (3x-15x+)
      const roll = Math.random();
      let targetCashout;
      if (roll < 0.45) {
        targetCashout = 1.15 + Math.random() * 1.1; // 1.15 - 2.25
      } else if (roll < 0.8) {
        targetCashout = 2.25 + Math.random() * 3.0; // 2.25 - 5.25
      } else if (roll < 0.95) {
        targetCashout = 5.25 + Math.random() * 10.0;
      } else {
        targetCashout = 15.0 + Math.random() * 45.0;
      }

      bets.push({
        id: `bot-${i}-${Math.random().toString(36).slice(2, 7)}`,
        isUser: false,
        name,
        initials: name[0],
        avatarColor: color,
        stake,
        targetCashout: Math.round(targetCashout * 100) / 100,
        cashedOutAt: null,
        winAmount: 0
      });
    }
    return bets;
  }

  function generateInitialHistory() {
    // Realistic initial recent history matching Aviator vibes
    return [
      1.01, 2.40, 1.03, 1.39, 1.11, 4.97, 3.42, 1.53,
      4.27, 2.00, 1.03, 5.00, 1.14, 20.71, 1.04, 1.00,
      1.00, 6.49, 1.88, 1.30, 1.18, 2.49, 1.01, 7.92,
      2.76, 87.83, 3.41, 10.23
    ];
  }

  function generateSeedTopWins() {
    return [
      { name: 'G****n', avatarColor: '#991b1b', stake: 500, mult: 87.83, win: 43915.00, roundMult: 87.83, time: 'Today' },
      { name: 'B****n', avatarColor: '#1d4ed8', stake: 250, mult: 42.10, win: 10525.00, roundMult: 51.40, time: 'Today' },
      { name: 'A****s', avatarColor: '#6d28d9', stake: 500, mult: 20.71, win: 10355.00, roundMult: 20.71, time: 'Today' },
      { name: 'H****7', avatarColor: '#047857', stake: 100, mult: 64.50, win: 6450.00, roundMult: 87.83, time: 'Today' },
      { name: 'D****8', avatarColor: '#b45309', stake: 100, mult: 31.20, win: 3120.00, roundMult: 38.90, time: 'Today' },
      { name: 'F****2', avatarColor: '#be185d', stake: 150, mult: 18.45, win: 2767.50, roundMult: 22.10, time: 'Today' },
      { name: 'L****8', avatarColor: '#0f766e', stake: 50, mult: 49.00, win: 2450.00, roundMult: 55.20, time: 'Today' }
    ];
  }

  global.AviatorFair = {
    randomHex,
    randomSeedText,
    sha256Hex,
    multiplierFromHash,
    computeRoundOutcome,
    generateBotBets,
    generateInitialHistory,
    generateSeedTopWins
  };
})(window);
