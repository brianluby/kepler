import { editTopic, editTopicInput, listTopics, listTopicsInput } from "../../ops/topics.js";
import { defineTool, type ToolDef } from "../tools.js";

export const topicTools: ToolDef[] = [
  defineTool({
    name: "topic_list",
    title: "List memory topics",
    description:
      "List a project's topics and active memory titles with their assignment ids. Omit project for About me. Unassigned memories have a null topicId. Reuse an existing topic when saving related memories. With suggest=true, review groups of at least three loose memories with similar local search vectors. Name coherent groups with topic_edit new and pass id=null to protect existing placements.",
    input: listTopicsInput,
    op: listTopics,
    writes: false,
  }),
  defineTool({
    name: "topic_edit",
    title: "Organize memory topics",
    description:
      "Create a topic with new, split by passing ids to new, rename, move memories, merge topics or undo an edit using its undoId. Use topic_list first. Keep each topic specific to a subject within one project. Omit project for About me. Moving without a destination returns memories to the asteroid belt. Memory text and history are preserved.",
    input: editTopicInput,
    op: editTopic,
    writes: true,
  }),
];
