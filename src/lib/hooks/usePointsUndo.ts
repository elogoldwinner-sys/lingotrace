import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useUndo } from "../../contexts/UndoContext";
import { undoPointsTransactions, type UndoableMark } from "../services/pointsService";

/**
 * After marks are saved, call the returned function with them: it shows the Undo toast (and arms Ctrl/⌘ + Z) so a
 * point given or deducted by mistake can be taken back in one click.
 */
export function usePointsUndo() {
  const { t } = useTranslation();
  const { push } = useUndo();

  return useCallback(
    (marks: UndoableMark[], who: string) => {
      if (marks.length === 0) return;
      const net = marks.reduce((sum, m) => sum + m.amount, 0);
      const students = new Set(marks.map((m) => m.studentId)).size;
      const label =
        marks.length > students
          ? t("undo.sheet", { defaultValue: "{{count}} marks saved for {{who}}", count: marks.length, who })
          : net >= 0
            ? t("undo.given", { defaultValue: "+{{amount}} given to {{who}}", amount: Math.abs(marks[0].amount), who })
            : t("undo.deducted", { defaultValue: "−{{amount}} deducted from {{who}}", amount: Math.abs(marks[0].amount), who });
      push({ label, run: () => undoPointsTransactions(marks) });
    },
    [push, t]
  );
}
