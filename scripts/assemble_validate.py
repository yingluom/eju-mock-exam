#!/usr/bin/env python3
r"""
Assemble extracted exam chunks, crop referenced figures from cleaned high-res PDF pages,
strictly validate against official answer keys and schemas, and emit final JSON files
into d:\EJUtest\data\exams\ and d:\EJUtest\data\manifest.json.
"""

import json
import re
import sys
from pathlib import Path

from extract_pdfs import SCRATCH_DIR, crop_figure

ROOT_DIR = Path(r"d:\EJUtest")
DATA_DIR = ROOT_DIR / "data"
EXAMS_OUT_DIR = DATA_DIR / "exams"
FIGURES_OUT_DIR = ROOT_DIR / "assets" / "figures"

PAGEMAPS_DIR = SCRATCH_DIR / "pagemaps"
EXTRACTED_DIR = SCRATCH_DIR / "extracted"

EXAM_META = [
    {
        "id": "jp-2023-2",
        "title": "2023年度 第2回 日本語",
        "year": 2023,
        "session": 2,
        "subject": "japanese",
        "hasListening": True,
        "durationMinutes": 125,
        "summaryBadges": ["記述 2題", "読解 25題", "聴読解 12題", "聴解 15題"],
    },
    {
        "id": "jp-2023-1",
        "title": "2023年度 第1回 日本語",
        "year": 2023,
        "session": 1,
        "subject": "japanese",
        "hasListening": False,
        "durationMinutes": 70,
        "summaryBadges": ["記述 2題", "読解 25題", "原PDF不含听力原文"],
    },
    {
        "id": "jp-2022-2",
        "title": "2022年度 第2回 日本語",
        "year": 2022,
        "session": 2,
        "subject": "japanese",
        "hasListening": False,
        "durationMinutes": 70,
        "summaryBadges": ["記述 2題", "読解 25題", "原PDF不含听力原文"],
    },
    {
        "id": "jp-2022-1",
        "title": "2022年度 第1回 日本語",
        "year": 2022,
        "session": 1,
        "subject": "japanese",
        "hasListening": True,
        "durationMinutes": 125,
        "summaryBadges": ["記述 2題", "読解 25題", "聴読解 12題", "聴解 15題"],
    },
    {
        "id": "jp-2021-2",
        "title": "2021年度 第2回 日本語",
        "year": 2021,
        "session": 2,
        "subject": "japanese",
        "hasListening": True,
        "durationMinutes": 125,
        "summaryBadges": ["記述 2題", "読解 25題", "聴読解 12題", "聴解 15題"],
    },
    {
        "id": "jp-2021-1",
        "title": "2021年度 第1回 日本語",
        "year": 2021,
        "session": 1,
        "subject": "japanese",
        "hasListening": True,
        "durationMinutes": 125,
        "summaryBadges": ["記述 2題", "読解 25題", "聴読解 12題", "聴解 15題"],
    },
    {
        "id": "jp-2020-2",
        "title": "2020年度 第2回 日本語",
        "year": 2020,
        "session": 2,
        "subject": "japanese",
        "hasListening": True,
        "durationMinutes": 125,
        "summaryBadges": ["記述 2題", "読解 25題", "聴読解 12題", "聴解 15題"],
    },
    {
        "id": "jp-2019-1",
        "title": "2019年度 第1回 日本語",
        "year": 2019,
        "session": 1,
        "subject": "japanese",
        "hasListening": True,
        "durationMinutes": 125,
        "summaryBadges": ["記述 2題", "読解 25題", "聴読解 12題", "聴解 15題"],
    },
    {
        "id": "math1-2023-2",
        "title": "2023年度 第2回 文科数学 (コース1 · Beta)",
        "year": 2023,
        "session": 2,
        "subject": "math1",
        "beta": True,
        "durationMinutes": 80,
        "summaryBadges": ["Beta 测试版", "大問 I〜IV (6小問)", "45個官方解答空位"],
    },
]

CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def check_no_control_chars(obj, path_str, errors):
    if isinstance(obj, str):
        if CONTROL_CHAR_RE.search(obj):
            errors.append(f"Control character found (likely broken LaTeX escape) at {path_str}: {repr(obj[:80])}")
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            check_no_control_chars(item, f"{path_str}[{idx}]", errors)
    elif isinstance(obj, dict):
        for k, v in obj.items():
            check_no_control_chars(v, f"{path_str}.{k}", errors)


def process_figure_crop(exam_id: str, item_id: str, item: dict, errors: list):
    fc = item.pop("figureCrop", None)
    if fc and isinstance(fc, dict):
        try:
            page = int(fc["page"])
            x1 = float(fc.get("x1", 5))
            y1 = float(fc["y1"])
            x2 = float(fc.get("x2", 95))
            y2 = float(fc["y2"])
            out_rel = f"./assets/figures/{exam_id}/{item_id}.png"
            out_abs = FIGURES_OUT_DIR / exam_id / f"{item_id}.png"
            crop_figure(exam_id, page, x1, y1, x2, y2, out_abs)
            if not out_abs.exists() or out_abs.stat().st_size == 0:
                errors.append(f"{exam_id}/{item_id}: cropped figure empty at {out_abs}")
            item["figure"] = out_rel
        except Exception as exc:
            errors.append(f"{exam_id}/{item_id}: crop failed ({exc})")
    elif item.get("figure"):
        fig_path = ROOT_DIR / item["figure"].lstrip("./")
        if not fig_path.exists() or fig_path.stat().st_size == 0:
            errors.append(f"{exam_id}/{item_id}: referenced figure missing {fig_path}")


def assemble_japanese(meta: dict, errors: list) -> dict:
    exam_id = meta["id"]
    has_listening = meta.get("hasListening", True)
    pagemap = json.loads((PAGEMAPS_DIR / f"{exam_id}.json").read_text(encoding="utf-8"))
    chunk_dir = EXTRACTED_DIR / exam_id

    writing = json.loads((chunk_dir / "writing.json").read_text(encoding="utf-8"))
    r1 = json.loads((chunk_dir / "reading_1.json").read_text(encoding="utf-8"))
    r2 = json.loads((chunk_dir / "reading_2.json").read_text(encoding="utf-8"))
    if has_listening:
        lr = json.loads((chunk_dir / "listening_reading.json").read_text(encoding="utf-8"))
        li = json.loads((chunk_dir / "listening.json").read_text(encoding="utf-8"))
    else:
        lr = {"questions": []}
        li = {"questions": []}

    passages = (r1.get("passages") or []) + (r2.get("passages") or [])
    reading_qs = (r1.get("questions") or []) + (r2.get("questions") or [])
    lr_qs = lr.get("questions") or []
    li_qs = li.get("questions") or []

    # Process crops
    for p in passages:
        process_figure_crop(exam_id, p["id"], p, errors)
    for q in reading_qs + lr_qs + li_qs:
        process_figure_crop(exam_id, q["id"], q, errors)

    # Validate counts & official keys
    official = pagemap["answerKey"]
    prompts = writing.get("prompts") or []
    if len(prompts) != 2:
        errors.append(f"{exam_id}: expected 2 writing prompts, got {len(prompts)}")
    for idx, pr in enumerate(prompts):
        if not (pr.get("prompt") or "").strip():
            errors.append(f"{exam_id}: writing prompt {idx+1} empty")

    def validate_q_list(qs, expected_nos, key_map, sec_name):
        by_no = {}
        for q in qs:
            ano = str(q["answerNo"])
            by_no[ano] = q
            if len(q.get("options") or []) != 4 or any(not str(o).strip() for o in q["options"]):
                errors.append(f"{exam_id} {sec_name} #{ano}: must have 4 non-empty options")
            exp = q.get("explanation") or {}
            if not (exp.get("summary") or "").strip():
                errors.append(f"{exam_id} {sec_name} #{ano}: missing explanation.summary")
            if len(exp.get("optionAnalysis") or []) != 4:
                errors.append(f"{exam_id} {sec_name} #{ano}: must have 4 optionAnalysis items")

            official_ans = key_map.get(ano)
            if official_ans is None:
                if not q.get("omittedKey") or q.get("correctAnswer") is not None:
                    errors.append(f"{exam_id} {sec_name} #{ano}: official key is null (※), expected omittedKey=true & correctAnswer=null")
            else:
                if q.get("correctAnswer") != official_ans:
                    errors.append(f"{exam_id} {sec_name} #{ano}: correctAnswer {q.get('correctAnswer')} != official {official_ans}")

        for no in expected_nos:
            if str(no) not in by_no:
                errors.append(f"{exam_id} {sec_name}: missing answerNo {no}")

    validate_q_list(reading_qs, range(1, 26), official["reading"], "reading")
    if has_listening:
        validate_q_list(lr_qs, range(1, 13), official["listeningReading"], "listeningReading")
        validate_q_list(li_qs, range(13, 28), official["listening"], "listening")

    for q in lr_qs:
        if q.get("omittedKey") and not (q.get("script") or []):
            q["script"] = [
                {
                    "speaker": "ナレーション",
                    "text": "試験問題として成立していますが、出版上の都合により本問題の掲載はいたしません。",
                }
            ]
        if not q.get("figure"):
            errors.append(f"{exam_id} listeningReading #{q['answerNo']}: missing cropped figure")
        if not (q.get("script") or []):
            errors.append(f"{exam_id} listeningReading #{q['answerNo']}: missing script")
    for q in li_qs:
        if not (q.get("script") or []):
            errors.append(f"{exam_id} listening #{q['answerNo']}: missing script")

    exam_obj = {
        **meta,
        "omittedNotes": pagemap.get("omittedNotes") or [],
        "sections": {
            "writing": writing,
            "reading": {
                "passages": passages,
                "questions": sorted(reading_qs, key=lambda x: x["answerNo"]),
            },
            "listeningReading": {
                "questions": sorted(lr_qs, key=lambda x: x["answerNo"]),
            },
            "listening": {
                "questions": sorted(li_qs, key=lambda x: x["answerNo"]),
            },
        },
    }
    check_no_control_chars(exam_obj, exam_id, errors)
    return exam_obj


def assemble_math(meta: dict, errors: list) -> dict:
    exam_id = meta["id"]
    pagemap = json.loads((PAGEMAPS_DIR / f"{exam_id}.json").read_text(encoding="utf-8"))
    chunk_dir = EXTRACTED_DIR / exam_id

    p1 = json.loads((chunk_dir / "part1.json").read_text(encoding="utf-8"))
    p2 = json.loads((chunk_dir / "part2.json").read_text(encoding="utf-8"))
    problems = (p1.get("problems") or []) + (p2.get("problems") or [])

    official = pagemap["answerKey"]
    expected_ids = ["I-1", "I-2", "II-1", "II-2", "III", "IV"]
    by_id = {pr["id"]: pr for pr in problems}

    for pid in expected_ids:
        if pid not in by_id:
            errors.append(f"{exam_id}: missing problem {pid}")
            continue
        pr = by_id[pid]
        process_figure_crop(exam_id, pr["id"], pr, errors)
        official_slots = official[pid]
        extracted_slots = {sl["label"]: str(sl["answer"]) for sl in pr.get("slots") or []}
        if extracted_slots != official_slots:
            errors.append(f"{exam_id} {pid}: slots mismatch!\n  extracted={extracted_slots}\n  official ={official_slots}")
        exp = pr.get("explanation") or {}
        if not (exp.get("summary") or "").strip():
            errors.append(f"{exam_id} {pid}: missing explanation.summary")
        if not (exp.get("steps") or []):
            errors.append(f"{exam_id} {pid}: missing explanation.steps")

    exam_obj = {
        **meta,
        "problems": [by_id[pid] for pid in expected_ids if pid in by_id],
    }
    check_no_control_chars(exam_obj, exam_id, errors)
    return exam_obj


def clean_snippet(text: str, max_len: int = 160) -> str:
    txt = re.sub(r"</?u>", "", text or "")
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt[:max_len] + ("…" if len(txt) > max_len else "")


def build_search_index(assembled_exams: list) -> dict:
    items = []
    for exam in assembled_exams:
        eid = exam["id"]
        etitle = exam["title"]
        year = exam["year"]
        subj = exam["subject"]

        if subj == "math1":
            for prob in exam.get("problems") or []:
                topic = prob.get("topic") or "数学"
                exp_sum = (prob.get("explanation") or {}).get("summary") or ""
                stem_clean = clean_snippet(prob.get("stem") or "", 140)
                search_text = " ".join([
                    etitle, str(year), prob.get("title") or prob["id"], topic,
                    prob.get("stem") or "", exp_sum,
                ])
                items.append({
                    "examId": eid,
                    "examTitle": etitle,
                    "year": year,
                    "subject": subj,
                    "sectionKey": prob["id"],
                    "sectionLabel": "文科数学 Beta",
                    "qid": prob["id"],
                    "label": prob.get("title") or prob["id"],
                    "title": topic,
                    "tags": [topic],
                    "vocab": [],
                    "snippet": stem_clean,
                    "searchText": clean_snippet(search_text, 1200),
                })
            continue

        secs = exam.get("sections") or {}

        # Writing prompts
        for pr in (secs.get("writing") or {}).get("prompts") or []:
            search_text = " ".join([
                etitle, str(year), "記述 作文", pr.get("title") or "",
                pr.get("prompt") or "", pr.get("chineseGuide") or "",
            ])
            items.append({
                "examId": eid,
                "examTitle": etitle,
                "year": year,
                "subject": subj,
                "sectionKey": "writing",
                "sectionLabel": "記述",
                "qid": pr["id"],
                "label": pr.get("title") or "記述問題",
                "title": clean_snippet(pr.get("prompt") or "", 72),
                "tags": ["記述作文"],
                "vocab": [],
                "snippet": clean_snippet(pr.get("chineseGuide") or pr.get("prompt") or "", 160),
                "searchText": clean_snippet(search_text, 1200),
            })

        # Reading passages + questions
        passages_by_id = {
            p["id"]: p for p in ((secs.get("reading") or {}).get("passages") or [])
        }
        for q in (secs.get("reading") or {}).get("questions") or []:
            passage = passages_by_id.get(q.get("passageId"), {})
            exp = q.get("explanation") or {}
            vocab_list = [
                f"{v.get('word', '')}({v.get('reading', '')}) {v.get('meaning', '')}".strip()
                for v in (exp.get("vocab") or [])
            ]
            search_text = " ".join([
                etitle, str(year), "読解", q.get("label") or "",
                passage.get("title") or "", (passage.get("body") or "")[:900],
                passage.get("source") or "",
                q.get("stem") or "", " ".join(q.get("options") or []),
                " ".join(q.get("tags") or []), " ".join(vocab_list),
                exp.get("summary") or "",
            ])
            items.append({
                "examId": eid,
                "examTitle": etitle,
                "year": year,
                "subject": subj,
                "sectionKey": "reading",
                "sectionLabel": "読解",
                "qid": q["id"],
                "label": q.get("label") or f"問{q['answerNo']}",
                "title": passage.get("title") or clean_snippet(q.get("stem") or "", 60),
                "tags": q.get("tags") or [],
                "vocab": vocab_list[:4],
                "snippet": clean_snippet(f"{q.get('stem') or ''} — {exp.get('summary') or ''}", 165),
                "searchText": clean_snippet(search_text, 1600),
            })

        # Listening-Reading & Listening
        for sec_key, sec_label in [("listeningReading", "聴読解"), ("listening", "聴解")]:
            for q in (secs.get(sec_key) or {}).get("questions") or []:
                exp = q.get("explanation") or {}
                vocab_list = [
                    f"{v.get('word', '')}({v.get('reading', '')}) {v.get('meaning', '')}".strip()
                    for v in (exp.get("vocab") or [])
                ]
                script_txt = " ".join(t.get("text") or "" for t in (q.get("script") or []))
                search_text = " ".join([
                    etitle, str(year), sec_label, q.get("label") or "",
                    q.get("stem") or "", script_txt[:900],
                    " ".join(q.get("options") or []),
                    " ".join(q.get("tags") or []), " ".join(vocab_list),
                    exp.get("summary") or "",
                ])
                items.append({
                    "examId": eid,
                    "examTitle": etitle,
                    "year": year,
                    "subject": subj,
                    "sectionKey": sec_key,
                    "sectionLabel": sec_label,
                    "qid": q["id"],
                    "label": q.get("label") or f"問{q['answerNo']}",
                    "title": clean_snippet(q.get("stem") or "", 68),
                    "tags": q.get("tags") or [],
                    "vocab": vocab_list[:4],
                    "snippet": clean_snippet(f"{exp.get('summary') or script_txt}", 165),
                    "searchText": clean_snippet(search_text, 1600),
                })

    return {"version": 1, "count": len(items), "items": items}


def main():
    EXAMS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    FIGURES_OUT_DIR.mkdir(parents=True, exist_ok=True)

    errors = []
    manifest_exams = []
    assembled_exams = []

    for meta in EXAM_META:
        exam_id = meta["id"]
        if meta["subject"] == "math1":
            exam_obj = assemble_math(meta, errors)
            stat_str = f"{len(exam_obj['problems'])} problems, {sum(len(p['slots']) for p in exam_obj['problems'])} slots"
        else:
            exam_obj = assemble_japanese(meta, errors)
            s = exam_obj["sections"]
            stat_str = (
                f"W:{len(s['writing']['prompts'])} "
                f"R:{len(s['reading']['questions'])} "
                f"LR:{len(s['listeningReading']['questions'])} "
                f"L:{len(s['listening']['questions'])}"
            )

        out_path = EXAMS_OUT_DIR / f"{exam_id}.json"
        out_path.write_text(json.dumps(exam_obj, ensure_ascii=False, indent=2), encoding="utf-8")
        manifest_exams.append(meta)
        assembled_exams.append(exam_obj)
        print(f"[ASSEMBLED] {exam_id}: {stat_str} -> {out_path}")

    manifest_path = DATA_DIR / "manifest.json"
    manifest_path.write_text(
        json.dumps({"version": 1, "exams": manifest_exams}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"[MANIFEST] {manifest_path}")

    search_index = build_search_index(assembled_exams)
    search_path = DATA_DIR / "search-index.json"
    search_path.write_text(
        json.dumps(search_index, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"[SEARCH-INDEX] {search_index['count']} items -> {search_path} ({search_path.stat().st_size / 1024:.1f} KB)")

    if errors:
        print("\n=== VALIDATION ERRORS ===", file=sys.stderr)
        for err in errors:
            print(" -", err, file=sys.stderr)
        sys.exit(1)

    print("\nALL 9 EXAMS VALIDATED 100% SUCCESSFULLY!")


if __name__ == "__main__":
    main()
