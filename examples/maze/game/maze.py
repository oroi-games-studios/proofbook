"""Maze: find the key, open the door, and do not fall in the pit. The game's rules, and how it is drawn."""

LEVELS = {
    # @ the player, k a key, D the door, # a wall, o a pit, . the floor
    "first-steps": ["#######", "#@..k.#", "#.###.#", "#....D#", "#######"],
    "the-pit": ["########", "#@.#..k#", "#..o...#", "#.##.#.#", "#....#D#", "########"],
    "two-rooms": ["#########", "#@..#..k#", "#.#.#.#.#", "#.#...#.#", "#D###...#", "#########"],
}
MOVES = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}
COLOURS = {"#": (41, 54, 111), ".": (194, 195, 199), "@": (255, 0, 77), "k": (255, 236, 39), "D": (171, 82, 54), "o": (0, 0, 0)}
WIDTH, HEIGHT, SCALE = 160, 90, 8
TILE = 8


class Game:
    def __init__(self, rows):
        self.rows = rows
        self.x, self.y = next((r.index("@"), y) for y, r in enumerate(rows) if "@" in r)
        self.has_key = False
        self.ended = None
        self.sounds = []

    def tile(self, x, y):
        t = self.rows[y][x]
        return "." if t == "@" or (t == "k" and self.has_key) else t

    def allowed(self):
        if self.ended:
            return []
        found = []
        for name, (dx, dy) in MOVES.items():
            t = self.tile(self.x + dx, self.y + dy)
            if t != "#" and (t != "D" or self.has_key):
                found.append(name)
        return found

    def move(self, name):
        dx, dy = MOVES[name]
        self.x, self.y = self.x + dx, self.y + dy
        self.sounds = ["step"]
        t = self.tile(self.x, self.y)
        if t == "k":
            self.has_key = True
            self.sounds.append("key")
        elif t == "o":
            self.ended = "lost"
        elif t == "D":
            self.ended = "won"

    def frame(self):
        """The screen as rows of colours, one for each art pixel."""
        left = (WIDTH - len(self.rows[0]) * TILE) // 2
        top = (HEIGHT - len(self.rows) * TILE) // 2
        screen = [[(29, 43, 83)] * WIDTH for _ in range(HEIGHT)]
        for y, row in enumerate(self.rows):
            for x in range(len(row)):
                self._draw(screen, left + x * TILE, top + y * TILE, self.tile(x, y))
        self._draw(screen, left + self.x * TILE, top + self.y * TILE, "@")
        return screen

    @staticmethod
    def _draw(screen, left, top, tile):
        small = tile in "@k"
        for y in range(TILE):
            for x in range(TILE):
                edge = small and (x in (0, TILE - 1) or y in (0, TILE - 1))
                screen[top + y][left + x] = COLOURS["." if edge else tile]
