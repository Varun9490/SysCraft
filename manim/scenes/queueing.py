"""Queueing, rendered with Manim.

Renders the same story as the in-browser Remotion loop, but as a longer-form
video for lectures and embeds:

    manim -pqh manim/scenes/queueing.py QueueExplosion
"""

from manim import *  # noqa: F403

MU = 8.0  # service rate, requests per second


def rho_of(lam: float) -> float:
    return min(0.95, lam / MU)


def queue_of(lam: float) -> float:
    r = rho_of(lam)
    return r * r / (1 - r)


class QueueExplosion(Scene):
    def construct(self):
        title = Text("Why p99 explodes before the server is full", font_size=34).to_edge(UP)
        self.play(Write(title), run_time=1.2)

        lam = ValueTracker(3.0)

        server = Circle(radius=0.55, color=BLUE, fill_opacity=0.15).shift(RIGHT * 4.2 + DOWN * 0.2)
        server_label = Text("μ = 8/s", font_size=24, color=BLUE).move_to(server)
        queue_frame = Rectangle(width=2.6, height=2.4, color=YELLOW, fill_opacity=0.04).shift(LEFT * 0.4 + DOWN * 0.2)
        queue_label = Text("waiting requests", font_size=20, color=YELLOW).next_to(queue_frame, UP)

        queue_fill = always_redraw(
            lambda: Rectangle(
                width=2.4,
                height=max(0.04, min(2.2, queue_of(lam.get_value()) / 9 * 2.2)),
                color=YELLOW,
                fill_opacity=0.5,
                stroke_width=0,
            )
            .align_to(queue_frame, DOWN)
            .align_to(queue_frame, LEFT)
            .shift(RIGHT * 0.1)
        )

        meter_track = Rectangle(width=6, height=0.22, color=GREY_D, fill_opacity=0.25).shift(DOWN * 2.4 + LEFT * 1.6)
        meter_fill = always_redraw(
            lambda: Rectangle(
                width=max(0.01, 6 * rho_of(lam.get_value())),
                height=0.22,
                color=RED if rho_of(lam.get_value()) > 0.85 else (ORANGE if rho_of(lam.get_value()) > 0.7 else GREEN),
                fill_opacity=0.9,
                stroke_width=0,
            ).align_to(meter_track, LEFT)
        )
        meter_label = always_redraw(
            lambda: Text(
                f"utilization ρ = {rho_of(lam.get_value()) * 100:.0f}%",
                font_size=22,
                color=WHITE,
            ).next_to(meter_track, UP)
        )
        p99 = always_redraw(
            lambda: Text(
                f"p99 ≈ {120 / (1 - rho_of(lam.get_value())):.0f} ms",
                font_size=30,
                color=RED if rho_of(lam.get_value()) > 0.85 else ORANGE,
            ).shift(DOWN * 2.9 + RIGHT * 4)
        )
        formula = Text("Lq = ρ² / (1 − ρ)", font_size=36, color=YELLOW).shift(DOWN * 1.4 + RIGHT * 4.2)

        self.play(FadeIn(server, server_label, queue_frame, queue_label, meter_track, formula), run_time=1)
        self.add(queue_fill, meter_fill, meter_label, p99)
        self.play(lam.animate.set_value(7.4), run_time=9, rate_func=smooth)

        callout = Text("median still looks fine", font_size=24, color=GREY_B).shift(DOWN * 3.3 + LEFT * 3)
        self.play(FadeIn(callout), run_time=0.5)
        self.wait(2)
