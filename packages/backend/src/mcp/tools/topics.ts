import { editTopic, editTopicInput, listTopics, listTopicsInput } from "../../ops/topics.js";
import { defineTool, type ToolDef } from "../tools.js";

export const topicTools: ToolDef[] = [
  defineTool({
    name: "topic_list",
    title: "List memory topics",
    description:
      "List a project's topics (with their old names as aliases) and active memory titles with their assignment ids. Omit project for About me. Unassigned memories have a null topicId and sit in the asteroid belt. A memory's topicId is its home topic; also lists the secondary topics it is listed in too, without a copy. Pass an existing topic's name as memory_save's topic hint. With suggest=true, review groups of at least three loose memories with similar local search vectors and suggest names to the user; only the user creates topics unless they have allowed agents to.",
    input: listTopicsInput,
    op: listTopics,
    writes: false,
  }),
  defineTool({
    name: "topic_edit",
    title: "Organize memory topics",
    description:
      "Move memories, merge topics or undo an edit using its undoId. Use topic_list first. Moving without a destination returns memories to the asteroid belt. add_secondary (ids and destination) lists memories in another existing topic too, without moving or copying them, at most 3 per memory and only for memories that have a home topic; remove_secondary undoes that. A merge or rename keeps the old name as an alias. new (with the ids of the memories that start it) and rename work only when the user has allowed agents to name topics, and are refused for a name a topic has or had, or for memories that clearly belong to another topic: move them there instead. Omit project for About me. Memory text and history are preserved.",
    input: editTopicInput,
    op: editTopic,
    writes: true,
  }),
];
