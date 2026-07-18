/* 中国象棋规则（前端/后端共用）
 * 棋盘: board[行][列]，行 0-9（0 为黑方底线/顶部，9 为红方底线/底部），列 0-8
 * 棋子: 大写=红方，小写=黑方  K将帅 A仕士 B相象 N马 R车 C炮 P兵
 * 胜负: 吃掉对方将/帅即胜（简化规则，不做将死判断）
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.XiangqiRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const ROWS = 10, COLS = 9;

  function initialBoard() {
    const E = null;
    return [
      ['r','n','b','a','k','a','b','n','r'],
      [ E , E , E , E , E , E , E , E , E ],
      [ E ,'c', E , E , E , E , E ,'c', E ],
      ['p', E ,'p', E ,'p', E ,'p', E ,'p'],
      [ E , E , E , E , E , E , E , E , E ],
      [ E , E , E , E , E , E , E , E , E ],
      ['P', E ,'P', E ,'P', E ,'P', E ,'P'],
      [ E ,'C', E , E , E , E , E ,'C', E ],
      [ E , E , E , E , E , E , E , E , E ],
      ['R','N','B','A','K','A','B','N','R'],
    ];
  }

  const isRed = (p) => !!p && p === p.toUpperCase();
  const colorOf = (p) => (p ? (isRed(p) ? 'red' : 'black') : null);
  const inBoard = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

  function inPalace(r, c, color) {
    if (c < 3 || c > 5) return false;
    return color === 'red' ? r >= 7 && r <= 9 : r >= 0 && r <= 2;
  }

  function findGenerals(board) {
    let K = null, k = null;
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        if (board[r][c] === 'K') K = [r, c];
        else if (board[r][c] === 'k') k = [r, c];
      }
    return { K, k };
  }

  // 两将是否照面（同列且中间无子）
  function generalsFacing(board) {
    const { K, k } = findGenerals(board);
    if (!K || !k || K[1] !== k[1]) return false;
    const c = K[1];
    for (let r = Math.min(K[0], k[0]) + 1; r < Math.max(K[0], k[0]); r++)
      if (board[r][c]) return false;
    return true;
  }

  function countBetween(board, r1, c1, r2, c2) {
    let n = 0;
    if (r1 === r2) {
      for (let c = Math.min(c1, c2) + 1; c < Math.max(c1, c2); c++) if (board[r1][c]) n++;
    } else if (c1 === c2) {
      for (let r = Math.min(r1, r2) + 1; r < Math.max(r1, r2); r++) if (board[r][c1]) n++;
    } else return -1;
    return n;
  }

  // 棋子本身的走法是否合法（不含照面过滤）
  function pieceRuleOk(board, fr, fc, tr, tc, p) {
    const dr = tr - fr, dc = tc - fc;
    const adr = Math.abs(dr), adc = Math.abs(dc);
    const color = colorOf(p);
    const target = board[tr][tc];
    const t = p.toUpperCase();

    switch (t) {
      case 'K': {
        // 飞将：同列无阻隔可直接吃对方将
        if (target && target.toUpperCase() === 'K' && fc === tc && countBetween(board, fr, fc, tr, tc) === 0)
          return true;
        return adr + adc === 1 && inPalace(tr, tc, color);
      }
      case 'A':
        return adr === 1 && adc === 1 && inPalace(tr, tc, color);
      case 'B': {
        if (adr !== 2 || adc !== 2) return false;
        if (color === 'red' && tr < 5) return false; // 不能过河
        if (color === 'black' && tr > 4) return false;
        return !board[fr + dr / 2][fc + dc / 2]; // 塞象眼
      }
      case 'N': {
        if (!((adr === 2 && adc === 1) || (adr === 1 && adc === 2))) return false;
        const lr = adr === 2 ? fr + dr / 2 : fr;
        const lc = adc === 2 ? fc + dc / 2 : fc;
        return !board[lr][lc]; // 蹩马腿
      }
      case 'R':
        return (fr === tr || fc === tc) && countBetween(board, fr, fc, tr, tc) === 0;
      case 'C': {
        if (fr !== tr && fc !== tc) return false;
        const n = countBetween(board, fr, fc, tr, tc);
        return target ? n === 1 : n === 0; // 吃子隔一子，不吃不可隔子
      }
      case 'P': {
        const forward = color === 'red' ? -1 : 1;
        if (dc === 0 && dr === forward) return true;
        const crossed = color === 'red' ? fr <= 4 : fr >= 5; // 已过河
        return crossed && dr === 0 && adc === 1;
      }
    }
    return false;
  }

  function applyMove(board, fr, fc, tr, tc) {
    const captured = board[tr][tc];
    board[tr][tc] = board[fr][fc];
    board[fr][fc] = null;
    return captured;
  }

  // 完整校验：返回 {ok:true} 或 {ok:false, reason}
  function validateMove(board, fr, fc, tr, tc, color) {
    if (!inBoard(fr, fc) || !inBoard(tr, tc)) return { ok: false, reason: '超出棋盘' };
    if (fr === tr && fc === tc) return { ok: false, reason: '原地不动' };
    const p = board[fr][fc];
    if (!p) return { ok: false, reason: '这里没有棋子' };
    if (colorOf(p) !== color) return { ok: false, reason: '不能走对方的棋子' };
    const target = board[tr][tc];
    if (target && colorOf(target) === color) return { ok: false, reason: '不能吃自己的棋子' };
    if (!pieceRuleOk(board, fr, fc, tr, tc, p)) return { ok: false, reason: '不符合走法' };
    // 走后不能让两将照面（吃将直接获胜除外）
    if (!(target && target.toUpperCase() === 'K')) {
      const sim = board.map((row) => row.slice());
      applyMove(sim, fr, fc, tr, tc);
      if (generalsFacing(sim)) return { ok: false, reason: '两将不能照面' };
    }
    return { ok: true };
  }

  // 某位置棋子的全部合法落点，返回 [[r,c],...]
  function legalMoves(board, fr, fc) {
    const p = board[fr] && board[fr][fc];
    if (!p) return [];
    const color = colorOf(p);
    const out = [];
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        if (validateMove(board, fr, fc, r, c, color).ok) out.push([r, c]);
    return out;
  }

  return { ROWS, COLS, initialBoard, isRed, colorOf, validateMove, legalMoves, applyMove, generalsFacing, findGenerals };
});
