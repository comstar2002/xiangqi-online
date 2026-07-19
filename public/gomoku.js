/* 五子棋规则（前端/后端共用）
 * 棋盘: 15x15，board[行][列]，值为 null / 'red' / 'black'
 * red 座位执黑先手，black 座位执白后手（简化规则，无禁手）
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.GomokuRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SIZE = 15;

  function initialBoard() {
    return Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  }

  function validateMove(board, r, c) {
    if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return { ok: false, reason: '超出棋盘' };
    if (board[r][c]) return { ok: false, reason: '此处已有棋子' };
    return { ok: true };
  }

  function applyMove(board, r, c, color) {
    board[r][c] = color;
  }

  // 最后落子是否形成五连
  function checkWin(board, r, c) {
    const p = board[r] && board[r][c];
    if (!p) return false;
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (const [dr, dc] of dirs) {
      let n = 1;
      for (const s of [1, -1]) {
        let i = r + dr * s, j = c + dc * s;
        while (i >= 0 && i < SIZE && j >= 0 && j < SIZE && board[i][j] === p) {
          n++; i += dr * s; j += dc * s;
        }
      }
      if (n >= 5) return true;
    }
    return false;
  }

  // 棋盘已满（和棋）
  function isFull(board) {
    return board.every((row) => row.every((cell) => cell));
  }

  return { SIZE, initialBoard, validateMove, applyMove, checkWin, isFull };
});
