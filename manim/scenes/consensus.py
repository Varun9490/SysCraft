"""Raft consensus, rendered with Manim.

    manim -pqh manim/scenes/consensus.py MajorityMatters
"""

from manim import *  # noqa: F403


class MajorityMatters(Scene):
    def construct(self):
        title = Text("A leader without a majority can say yes, but cannot commit", font_size=28).to_edge(UP)
        self.play(Write(title), run_time=1)

        nodes = VGroup(
            *[
                VGroup(
                    Circle(radius=0.42, color=GREY_B, fill_opacity=0.12),
                    Text(f"N{i + 1}", font_size=22),
                )
                for i in range(5)
            ]
        )
        nodes.arrange(RIGHT, buff=0.9).shift(DOWN * 0.5)
        self.play(LaggedStart(*[FadeIn(node) for node in nodes], lag_ratio=0.12))

        leader_ring = Circle(radius=0.54, color=GREEN).move_to(nodes[0])
        leader_tag = Text("leader", font_size=20, color=GREEN).next_to(nodes[0], UP, buff=0.25)
        self.play(Create(leader_ring), FadeIn(leader_tag))

        heartbeats = VGroup(
            *[
                Arrow(nodes[0].get_right(), nodes[i].get_left(), buff=0.1, color=GREEN, stroke_width=2)
                for i in range(1, 5)
            ]
        )
        self.play(LaggedStart(*[GrowArrow(a) for a in heartbeats], lag_ratio=0.1), run_time=1.2)
        self.play(FadeOut(heartbeats), nodes[0][0].animate.set_color(RED), leader_ring.animate.set_color(RED), run_time=0.8)
        self.play(FadeOut(leader_tag), FadeOut(leader_ring))

        timeout = Text("election timeout…", font_size=22, color=YELLOW).next_to(nodes, DOWN, buff=0.6)
        self.play(FadeIn(timeout), run_time=0.4)

        votes = VGroup(
            *[
                Arrow(nodes[2].get_left(), nodes[i].get_right(), buff=0.1, color=YELLOW, stroke_width=2)
                for i in (1, 3)
            ]
        )
        new_ring = Circle(radius=0.54, color=GREEN).move_to(nodes[2])
        new_tag = Text("new leader", font_size=20, color=GREEN).next_to(nodes[2], UP, buff=0.25)
        self.play(LaggedStart(*[GrowArrow(v) for v in votes], lag_ratio=0.15), run_time=1)
        self.play(Create(new_ring), FadeIn(new_tag), FadeOut(timeout), FadeOut(votes))

        partition = DashedLine(UP * 1.6, DOWN * 1.6, color=RED).shift(RIGHT * 0.45 + DOWN * 0.5)
        partition_label = Text("partition", font_size=20, color=RED).next_to(partition, UP, buff=0.15)
        self.play(Create(partition), FadeIn(partition_label))

        committed = VGroup(*[Square(side_length=0.18, color=GREEN, fill_opacity=0.8) for _ in range(4)])
        committed.arrange(DOWN, buff=0.06).next_to(nodes[2], DOWN, buff=0.2)
        uncommitted = Square(side_length=0.18, color=ORANGE, fill_opacity=0.9).next_to(committed, DOWN, buff=0.06)
        minority = Text("accepts writes it can never commit", font_size=20, color=ORANGE).next_to(nodes[0], DOWN, buff=0.5)

        self.play(FadeIn(committed), FadeIn(uncommitted), FadeIn(minority))
        self.wait(1.5)
        self.play(uncommitted.animate.set_color(GREY_D).set_opacity(0.3), FadeOut(partition), FadeOut(partition_label))
        healed = Text("healed · uncommitted entries roll back", font_size=22, color=GREEN).to_edge(DOWN)
        self.play(FadeIn(healed))
        self.wait(2)
