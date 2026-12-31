"""DemandOps: fronts and sides of cardboard boxes, as pictures for the live 3D scene."""
import random

from kit import *

s = fresh(512, 288, 96, look="AgX - Medium High Contrast")
world("#ffffff", 0.75)
area((-6, -9, 9), (0, 0, 0), 5, 900)
card = mat("card", "#b47f49", rough=0.8)
n = noise_bump(card, 5, 0.25, 8, 0.04)
r = ramp(card, n.outputs[0], [(0.3, "#a06c39"), (0.7, "#c39058")])
link(card, r.outputs[0], bsdf(card).inputs["Base Color"])
tape = mat("tape", "#d8b27a", rough=0.2, coat=0.7)
paper = mat("paper", "#f3f1ea", rough=0.6)
ink = mat("ink", "#17191c", rough=0.7)
orange = mat("orange", "#f05a10", rough=0.5)
W, H = 3.2, 1.8
camera((0, -20, 0), (0, 0, 0), ortho=W)
back = box("b", (W * 0.985, 1, H * 0.975), (0, 0.5, 0), card, 0.05)
box("dark", (W * 2, 0.1, H * 2), (0, 1.2, 0), mat("d", "#1a120a", rough=1), 0)
render("card-side.png")
extra = []
def add(o): extra.append(o); return o
def clear():
    for o in extra: bpy.data.objects.remove(o)
    extra.clear()
for v in range(3):
    random.seed(v + 3)
    add(box("tape", (0.36, 0.012, H * 0.42), (0.1 * (v - 1), -0.004, H * 0.29), tape, 0))
    if v != 1:
        x = -0.95 if v == 0 else 0.9
        add(box("label", (0.95, 0.012, 0.66), (x, -0.006, -0.22), paper, 0))
        for i in range(22): add(box("bar", (random.choice([0.012, 0.02, 0.03]), 0.01, 0.24), (x - 0.38 + i * 0.036, -0.014, -0.34), ink, 0))
        for i, w in enumerate((0.7, 0.45)): add(box("line", (w, 0.01, 0.045), (x - 0.38 + w / 2, -0.014, 0.0 - i * 0.1), ink, 0))
    else:
        add(box("stripe", (W * 0.985, 0.012, 0.2), (0, -0.006, -0.55), orange, 0))
    for i in range(2):  # "this way up" arrows
        x = (1.1 if v == 0 else -1.25) + i * 0.3
        add(box("stem", (0.05, 0.01, 0.26), (x, -0.008, 0.3), ink, 0))
        add(mesh("head", [(x - 0.1, -0.01, 0.4), (x + 0.1, -0.01, 0.4), (x, -0.01, 0.56)], [(0, 1, 2)], ink, smooth=False))
    render(f"card-{v}.png")
    clear()
