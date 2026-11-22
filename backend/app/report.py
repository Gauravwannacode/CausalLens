"""Generate a paginated, vector PDF from the same models shown in the workspace."""
from html import escape
from io import BytesIO
from math import atan2, cos, sin
from pathlib import Path

import networkx as nx
import pandas as pd
from fastapi import HTTPException
from pydantic import BaseModel, FiniteFloat
from reportlab.graphics.shapes import Drawing, Line, Polygon, Rect, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import LongTable, PageBreak, Paragraph, SimpleDocTemplate, Spacer, TableStyle

from .analysis import analyze
from .datasets import profile
from .graph import Study, make_dag
from .intervention import Query, intervene

INK = colors.HexColor("#203b4e")
MUTED = colors.HexColor("#526f7e")
LINE = colors.HexColor("#dde9ee")
PAPER = colors.HexColor("#f4f8fa")
TEAL = colors.HexColor("#087969")
BLUE = colors.HexColor("#768bb0")
WIDTH = 504
REGULAR = "Helvetica"
BOLD = "Helvetica-Bold"
for regular, bold in [
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
]:
    if Path(regular).is_file() and Path(bold).is_file():
        pdfmetrics.registerFont(TTFont("Study", regular))
        pdfmetrics.registerFont(TTFont("StudyBold", bold))
        REGULAR, BOLD = "Study", "StudyBold"
        break

TEXT = ParagraphStyle("Body", fontName=REGULAR, fontSize=9, leading=14, textColor=INK, alignment=TA_LEFT, spaceAfter=7)
HEADING = ParagraphStyle("Heading", parent=TEXT, fontName=BOLD, fontSize=15, leading=19, spaceBefore=13, keepWithNext=True)
TITLE = ParagraphStyle("Title", parent=HEADING, fontSize=25, leading=31, spaceBefore=0, spaceAfter=9)
SMALL = ParagraphStyle("Small", parent=TEXT, fontSize=8, leading=11, spaceAfter=0)
HEADER = ParagraphStyle("Header", parent=SMALL, fontName=BOLD)
STUDY_TAG = ParagraphStyle("Tag", parent=HEADER, textColor=TEAL, spaceAfter=10)


class Scenario(BaseModel):
    """Optional completed intervention included in the report."""
    variable: str
    value: FiniteFloat


class ReportStudy(Study):
    """Study configuration and the optional intervention to reproduce."""
    scenario: Scenario | None = None


def paragraph(content: str, style=TEXT) -> Paragraph:
    """Escape analyst-supplied names before using the ReportLab markup parser."""
    return Paragraph(escape(content), style)


def fmt(value, places: int = 2) -> str:
    """Render undefined statistics and tiny p-values without losing precision."""
    if value is None:
        return "—"
    if places == 3 and value < 0.001:
        return "< 0.001"
    return f"{value:.{places}f}"


def short(text: str, maximum_width: int, font_size: int) -> str:
    """Fit a graph or chart label to a fixed width in the embedded font."""
    if pdfmetrics.stringWidth(text, REGULAR, font_size) <= maximum_width:
        return text
    while text and pdfmetrics.stringWidth(text + "…", REGULAR, font_size) > maximum_width:
        text = text[:-1]
    return text + "…"


def table(labels: list[str], rows: list[list], widths: list[int]) -> LongTable:
    """Build a wrapping table with repeated headers and light row rules."""
    content = [[paragraph(value, HEADER) for value in labels]]
    for row in rows:
        content.append([paragraph(str(value), SMALL) if isinstance(value, (str, int, float)) else value for value in row])
    result = LongTable(content, colWidths=widths, repeatRows=1, hAlign="LEFT")
    result.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), PAPER),
        ("LINEBELOW", (0, 0), (-1, -1), 0.45, LINE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    return result


def comparison(result: dict) -> Drawing:
    """Draw Pearson r and the standardized ATE against a shared scale."""
    chart = Drawing(WIDTH, 94)
    pairs = [("Pearson correlation", result["correlation"], BLUE), ("Standardized causal effect", result["standardized"], TEAL)]
    bound = max(0.6, *(abs(value) for _, value, _ in pairs))
    left, span = 132, 328
    diverging = any(value < 0 for _, value, _ in pairs)
    zero = left + (span / 2 if diverging else 0)
    scale = (span / 2 if diverging else span) / bound
    chart.add(Rect(0, 0, WIDTH, 94, fillColor=PAPER, strokeColor=LINE, rx=5, ry=5))
    chart.add(Line(zero, 13, zero, 78, strokeColor=LINE))
    for y, (label, value, color) in zip((56, 28), pairs):
        end = zero + value * scale
        chart.add(String(10, y + 3, label, fontName=REGULAR, fontSize=8, fillColor=INK))
        chart.add(Rect(min(end, zero), y, abs(end - zero), 12, fillColor=color, strokeColor=None))
        chart.add(String(471, y + 3, fmt(value), fontName=BOLD, fontSize=8, fillColor=color))
    return chart


def graph_chart(graph: nx.DiGraph, study: Study, result: dict) -> Drawing:
    """Lay out a compact, directed graph and annotate the treatment-outcome edge."""
    layers = list(nx.topological_generations(graph))
    largest = max(map(len, layers))
    height = min(505, max(138, len(layers) * (45 + ((largest - 1) // 5) * 31) + 23))
    layer_height = (height - 18) / len(layers)
    row_spacing = min(31, layer_height / ((largest - 1) // 5 + 1))
    half_node = min(10, row_spacing / 2 - 2)
    node_w = min(92, WIDTH / max(1, min(largest, 5)) - 11)
    pos = {}
    drawing = Drawing(WIDTH, height)
    drawing.add(Rect(0, 0, WIDTH, height, fillColor=PAPER, strokeColor=LINE, rx=5, ry=5))
    for level, group in enumerate(layers):
        for start in range(0, len(group), 5):
            row = group[start:start + 5]
            for index, name in enumerate(row):
                x = (index + 0.5) * WIDTH / len(row)
                y = height - 17 - level * layer_height - (start // 5) * row_spacing
                pos[name] = (x, y)
    for source, target in graph.edges:
        x, y = pos[source]
        end_x, end_y = pos[target]
        start_y, finish_y = y - half_node, end_y + half_node
        angle = atan2(finish_y - start_y, end_x - x)
        primary = source == result.get("treatment") and target == study.outcome and "estimates" in result
        color = TEAL if primary else colors.HexColor("#879eac")
        drawing.add(Line(x, start_y, end_x, finish_y, strokeColor=color, strokeWidth=1.45 if primary else 0.8))
        tip = [end_x, finish_y]
        for delta in (0.5, -0.5):
            tip.extend([end_x - 7 * cos(angle + delta), finish_y - 7 * sin(angle + delta)])
        drawing.add(Polygon(tip, fillColor=color, strokeColor=None))
        if primary:
            drawing.add(String((x + end_x) / 2 + 5, (start_y + finish_y) / 2, "ATE " + fmt(result["estimates"][0]["effect"]),
                               fontName=BOLD, fontSize=8, fillColor=TEAL))
    for name, (x, y) in pos.items():
        color = (colors.HexColor("#e8e9f7") if name == study.outcome else
                 colors.HexColor("#dcefe7") if name in study.treatments else colors.white)
        drawing.add(Rect(x - node_w / 2, y - half_node, node_w, half_node * 2, rx=4, ry=4, fillColor=color, strokeColor=LINE))
        drawing.add(String(x, y - 2.5, short(name, node_w - 8, 7), textAnchor="middle", fontName=REGULAR, fontSize=7, fillColor=INK))
    return drawing


def sparklines(distribution: list[dict]) -> Drawing:
    """Render the same compact histogram or frequency chart as the dataset view."""
    drawing = Drawing(122, 18)
    maximum = max((item["count"] for item in distribution), default=1) or 1
    for index, item in enumerate(distribution):
        drawing.add(Rect(index * 11, 0, 8, max(1, 18 * item["count"] / maximum), fillColor=TEAL, strokeColor=None))
    return drawing


def intervention_chart(scenario: dict) -> Drawing:
    """Render aligned baseline and intervention probabilities with a common scale."""
    chart = Drawing(WIDTH, 165)
    width = (WIDTH - 53) / len(scenario["labels"])
    max_probability = max(*scenario["baseline"], *scenario["intervention"], 0.05)
    for index in range(4):
        y = 34 + 33 * index
        chart.add(Line(39, y, WIDTH - 9, y, strokeColor=LINE, strokeWidth=0.55))
        chart.add(String(5, y - 2, f"{max_probability * index / 3:.0%}", fontName=REGULAR, fontSize=7, fillColor=MUTED))
    for i, label in enumerate(scenario["labels"]):
        x = 42 + i * width
        for j, (key, color) in enumerate((("baseline", BLUE), ("intervention", TEAL))):
            chart.add(Rect(x + width * (0.13 + j * 0.35), 34, width * 0.33, 99 * scenario[key][i] / max_probability,
                           fillColor=color, strokeColor=None))
        chart.add(String(x + width / 2, 20, short(label, width - 3, 6), textAnchor="middle", fontName=REGULAR, fontSize=6, fillColor=INK))
    for x, color, label in [(44, BLUE, "Modeled baseline"), (157, TEAL, "After intervention")]:
        chart.add(Rect(x, 148, 7, 7, fillColor=color, strokeColor=None))
        chart.add(String(x + 12, 148, label, fontName=REGULAR, fontSize=8, fillColor=INK))
    return chart


def page(canvas, document) -> None:
    """Add a small, consistent report footer."""
    canvas.setFont(REGULAR, 8)
    canvas.setFillColor(MUTED)
    canvas.setStrokeColor(LINE)
    canvas.line(54, 37, 558, 37)
    canvas.drawString(54, 24, "CausalLens  /  Research report")
    canvas.drawRightString(558, 24, f"Page {document.page}")


def export_report(study: ReportStudy, frame: pd.DataFrame) -> BytesIO:
    """Write findings, estimates, checks, graph, distributions and data profile."""
    dag = make_dag(study, frame)
    analysis = analyze(study, frame)
    title = study.path.rsplit("/", 1)[-1] if study.path else "training_outcomes.csv"
    objects = [paragraph("CAUSALLENS  /  RESEARCH REPORT", STUDY_TAG), paragraph("Causal analysis", TITLE),
               paragraph(f"{title} · {analysis['rows']:,} analysis rows · {analysis['dropped']:,} incomplete rows excluded"
                         + (" · random analysis sample" if analysis["sampled"] else ""))]
    for index, finding in enumerate(analysis["results"]):
        if index:
            objects.append(PageBreak())
        objects.append(paragraph(f"Treatment: {finding['treatment']}", HEADING))
        if "reason" in finding:
            objects.extend([paragraph(finding["reason"]), graph_chart(dag, study, finding)])
            continue
        objects.extend([paragraph(finding["summary"]),
                        paragraph("Adjustment set: " + (", ".join(finding["adjustment"]) or "None implied by the DAG")),
                        graph_chart(dag, study, finding),
                        paragraph("Observed association and adjusted effect", HEADING), comparison(finding),
                        paragraph("The effect is standardized in the chart. The table reports original outcome units."),
                        paragraph("Estimator comparison", HEADING),
                        table(["Estimator", "ATE", "95% CI", "p-value"], [[
                            row["method"] + (f" · {row['reason']}" if row.get("reason") else ""),
                            fmt(row.get("effect")), " to ".join(fmt(v) for v in row.get("ci", [])) or "—",
                            fmt(row.get("pValue"), 3),
                        ] for row in finding["estimates"]], [259, 55, 112, 78]),
                        paragraph("Refutation tests", HEADING),
                        table(["Check", "Perturbed estimate", "p-value", "Status"], [[
                            check["name"] + " · " + check["description"], fmt(check.get("effect")),
                            fmt(check.get("pValue"), 3), check["status"],
                        ] for check in finding["refutations"]], [270, 92, 64, 78]),
                        Spacer(1, 7),
                        paragraph("These checks probe specific failure modes. Causal interpretation depends on the stated DAG and the estimator assumptions.")])
    if study.scenario:
        query = Query.model_validate({**study.model_dump(), **study.scenario.model_dump()})
        scenario = intervene(query, frame)
        objects.extend([paragraph("Interventional query", HEADING),
                        paragraph(f"{scenario['outcome']} under do({scenario['variable']} = {scenario['value']:g})"),
                        intervention_chart(scenario),
                        paragraph(f"{scenario['method']}. {scenario['detail']}")])
    objects.extend([paragraph("Dataset profile", HEADING),
                    paragraph(f"{len(frame):,} observations · {len(frame.columns)} variables"),
                    table(["Variable", "Type", "Missing", "Distribution"], [[
                        column["name"], column["kind"], column["missing"], sparklines(column["distribution"])
                    ] for column in profile(frame)["columns"]], [202, 85, 72, 145])])
    stream = BytesIO()
    document = SimpleDocTemplate(stream, pagesize=(612, 792), leftMargin=48, rightMargin=48,
                                 topMargin=39, bottomMargin=47, title="CausalLens research report",
                                 author="CausalLens")
    document.build(objects, onFirstPage=page, onLaterPages=page)
    stream.seek(0)
    return stream
