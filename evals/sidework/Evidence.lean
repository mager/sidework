import Lean.Data.Json

open Lean

/-- Keep the identity and the evidence in the same row throughout the check. -/
structure Evidence where
  pr : String
  status : String
  kind : String
  url : String
  deriving DecidableEq, FromJson

def passes (expected actual : List Evidence) : Bool :=
  decide (expected ≠ [] ∧ actual.Perm expected)

/-- A passing result cannot attach a URL or signal to an unexpected PR. -/
theorem noUnexpectedRow (expected actual : List Evidence)
    (ok : passes expected actual = true)
    (row : Evidence) (seen : row ∈ actual) : row ∈ expected := by
  unfold passes at ok
  have h := of_decide_eq_true ok
  exact h.2.mem_iff.mp seen

/-- Even repeated rows must occur exactly as often as the fixture specifies.
    The reverse implication rules out a checker that rejects everything. -/
theorem passes_iff_counts (expected actual : List Evidence) :
    passes expected actual = true ↔
      expected ≠ [] ∧ ∀ row, actual.count row = expected.count row := by
  simp only [passes, decide_eq_true_eq, List.perm_iff_count]

structure Sample where
  expected : List Evidence
  actual : List Evidence
  deriving FromJson

/-- Read data as JSON, so no part of a GitHub response becomes Lean source. -/
def main : IO Unit := do
  let line ← (← IO.getStdin).getLine
  let json ← IO.ofExcept (Json.parse line)
  let samples ← IO.ofExcept (fromJson? (α := List Sample) json)
  if samples.isEmpty then throw (IO.userError "No samples")
  IO.println (toJson (samples.map fun s => passes s.expected s.actual)).compress
