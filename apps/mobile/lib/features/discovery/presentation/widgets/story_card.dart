import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../../domain/story_summary.dart';

class StoryCard extends StatelessWidget {
  const StoryCard({required this.story, required this.onTap, super.key});

  final StorySummary story;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (story.coverUrl != null)
                    CachedNetworkImage(
                      imageUrl: story.coverUrl!,
                      fit: BoxFit.cover,
                      placeholder: (_, __) => const ColoredBox(color: Color(0xFF1A141C)),
                      errorWidget: (_, __, ___) => const ColoredBox(color: Color(0xFF1A141C)),
                    )
                  else
                    const ColoredBox(color: Color(0xFF1A141C)),

                  // Premium rozeti kapakta durur; seçeneklerin yanında DEĞİL.
                  if (story.isPremium)
                    const Positioned(
                      top: 8,
                      right: 8,
                      child: Icon(Icons.workspace_premium, size: 18, color: Colors.amber),
                    ),

                  if (story.progressPercent != null)
                    Positioned(
                      left: 0,
                      right: 0,
                      bottom: 0,
                      child: LinearProgressIndicator(
                        value: story.progressPercent! / 100,
                        minHeight: 3,
                      ),
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            story.title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(context).textTheme.titleSmall,
          ),
          Text(
            story.shortHook,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}
