import React from "react";
import "./_group.css";
import "./_refinement.css";
import { NotebookRefinement } from "./_Refinement";

export function Landscape() {
  return <NotebookRefinement initialStage="duration" landscape />;
}
