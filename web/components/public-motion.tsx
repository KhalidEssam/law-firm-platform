'use client';
import Image from 'next/image';
import { useRef, type ReactNode } from 'react';
import {
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'motion/react';

export const ease = [0.22, 1, 0.36, 1] as const;

export function Skyline({
  children,
  home = false,
}: {
  children: ReactNode;
  home?: boolean;
}) {
  const hero = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: hero,
    offset: ['start start', 'end start'],
  });
  const drift = useTransform(scrollYProgress, [0, 1], [0, home ? 54 : 18]);
  return (
    <section
      ref={hero}
      className={home ? 'hero' : 'intro'}
      aria-labelledby="welcome"
    >
      <motion.div
        className="river"
        aria-hidden="true"
        style={{ y: reduced ? 0 : drift }}
      >
        <Image
          src="/cairo-at-dusk.webp"
          unoptimized
          alt=""
          width={1900}
          height={828}
          preload
        />
      </motion.div>

      {children}
    </section>
  );
}

// The resting state is server rendered. A visible section only settles once.
export function Chapter({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className="chapter"
      initial={false}
      whileInView={reduced ? undefined : { y: [12, 0] }}
      viewport={{ once: true, margin: '0px 0px 18px 0px' }}
      transition={{ duration: 0.62, ease }}
    >
      {children}
    </motion.div>
  );
}
