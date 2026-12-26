import { createPlazaRuntime, type PlazaRuntime } from "./runtime";
import { getPost, posts } from "./read";
import { createPost, deletePost, pin, updatePost } from "./write";
import { addComment, comments, deleteComment, like } from "./responses";
import { image, photos, uploadImage } from "./media";
import type { Db } from "@jiaoji/db";
import type { CardReader, ObjectStore } from "@jiaoji/server";
import type { EventSignups } from "../service";

function expose(runtime: PlazaRuntime) {
  return {
    posts: posts.bind(null, runtime),
    getPost: getPost.bind(null, runtime),
    createPost: createPost.bind(null, runtime),
    updatePost: updatePost.bind(null, runtime),
    deletePost: deletePost.bind(null, runtime),
    pin: pin.bind(null, runtime),
    like: like.bind(null, runtime),
    comments: comments.bind(null, runtime),
    addComment: addComment.bind(null, runtime),
    deleteComment: deleteComment.bind(null, runtime),
    uploadImage: uploadImage.bind(null, runtime),
    image: image.bind(null, runtime),
    photos: photos.bind(null, runtime),
  };
}

export type PlazaService = ReturnType<typeof createPlazaService>;

export function createPlazaService(
  db: Db,
  {
    clock = () => new Date(),
    objects,
    cards: cardsOf,
    signups,
  }: {
    clock?: () => Date;
    objects?: ObjectStore;
    cards: CardReader;
    signups: EventSignups;
  },
) {
  return expose(createPlazaRuntime(db, { clock, objects, cards: cardsOf, signups }));
}
