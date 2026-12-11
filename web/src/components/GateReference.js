import useAccount from "@/lib/useAccount";

/**
 * Where a gate is explained in the exchange's own sources, shown to an operator only.
 *
 * Every gate in `lib/navigation.js` carries a `reference`: the note or the source file that
 * says why a page is waiting. Printed under a gate, it read `notes/33-position-fusion.md §5`
 * or `crates/olduvai-server/src/finance.rs` to a grower who has neither. ⭐ The gate's title and
 * its sentence are for the participant and stay. The pointer into the repository is for whoever
 * runs the exchange, and is shown to them, labelled as theirs.
 */
export default function GateReference({ gate, className = "mt-4 text-[11px] text-muted/50" }) {
  const { account } = useAccount();
  if (!gate?.reference || account?.role !== "operator") return null;
  return <p className={className}>For operators: {gate.reference}</p>;
}
