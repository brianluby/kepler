import { editTopic, editTopicInput, listTopics, listTopicsInput } from "../../ops/topics.js";
import { defineTool, type ToolDef } from "../tools.js";

export const topicTools: ToolDef[] = [
  defineTool({
    name: "topic_list",
    title: "List memory topics",
    description:
      "List a project's topics (with their old names as aliases) and active memory titles with their assignment ids. Omit project for About me. Unassigned memories have a null topicId and sit in the asteroid belt. Pass an existing topic's name as memory_save's topic hint. With suggest=true, review groups of at least three loose memories with similar local search vectors and suggest names to the user; only the user creates topics unless they have allowed agents to.",
    input: listTopicsInput,
    op: listTopics,
    writes: false,
  }),
  defineTool({
    name: "topic_edit",
    title: "Organize memory topics",
    description:
      "Rename, move memories, merge topics or undo an edit using its undoId. Use topic_list first. Moving without a destination returns memories to the asteroid belt. A rename or merge keeps the old name as an alias. new (with the ids of the memories that start it) works only when the user has allowed agents to create topics, and is refused for a name an existing topic already has or for loose memories that clearly match an existing topic: move them there instead. Keep each topic specific to a subject within one project. Omit project for About me. Memory text and history are preserved.",
    input: editTopicInput,
    op: editTopic,
    writes: true,
  }),
];
